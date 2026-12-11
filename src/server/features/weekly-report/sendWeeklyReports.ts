import {
  getWeeklyReportEventConfig,
  sendWeeklyReportEvent,
} from "@/server/email/loops";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import {
  GscNotConnectedError,
  isExpectedGrantFailure,
} from "@/server/features/gsc/services/GscService";
import {
  getAccessibleProject,
  getProjectOrganizationId,
} from "@/server/features/projects/services/projects";
import {
  getOptionalEnvValue,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";
import {
  isWorkflowActive,
  readWorkflowStatus,
  startWorkflow,
} from "@/server/lib/startWorkflow";
import { isGuestEmail } from "@/shared/guest-account";
import { WeeklyReportSendStatus } from "@/shared/weekly-report";
import { WeeklyReportRepository } from "./WeeklyReportRepository";
import {
  buildWeeklyReport,
  type WeeklyReportEventProperties,
} from "./weeklyReportContent";
import {
  getWeeklyReportWeek,
  type WeeklyReportWeek,
} from "./weeklyReportWindow";

// Users handled per Workflow step: keeps each step well under Cloudflare
// Workflows' subrequest and wall-time budgets (~15-20s per step, ~720 steps
// for 28.7k users out of the 10,000-step limit).
export const WEEKLY_REPORT_BATCH_SIZE = 40;
// Only people who used the app this recently get the report.
const ACTIVE_WITHIN_MS = 30 * 24 * 60 * 60_000;
// Overlap Search Console fetches across a few users without exceeding a
// Worker's 6 outbound connections.
const USER_CONCURRENCY = 3;
// Loops enforces 10 req/s across the whole team (auth verification, password
// resets, invitations, onboarding and billing included). Spacing weekly sends
// to ~3.5 req/s leaves >6 req/s headroom for real-time mail and finishes ~28k
// users in ~2 hours.
const MIN_LOOPS_SEND_INTERVAL_MS = 285;
// When Loops reports <= 3 requests left in the team window, yield politely.
const LOW_HEADROOM_THRESHOLD = 3;
const LOW_HEADROOM_PAUSE_MS = 1_000;
// Deterministic weekly workflow IDs so a Monday crash resumes unclaimed users
// without ever starting two runs concurrently.
const MAX_WORKFLOW_ATTEMPTS = 3;

type Candidate = Awaited<
  ReturnType<typeof WeeklyReportRepository.listCandidates>
>[number];

export type WeeklyReportBatchResult = {
  nextCursor: string | null;
  candidates: number;
  sent: number;
  skipped: number;
  failed: number;
};

/** Cron entrypoint: starts this week's `WeeklyReportWorkflow` once on Monday
 *  morning (and resumes it if a run crashes partway through). Every other
 *  5-minute tick sees the workflow running or complete and returns quickly. */
export async function enqueueWeeklyReportWorkflow(
  env: Pick<Env, "WEEKLY_REPORT_WORKFLOW">,
) {
  if (!(await isHostedServerAuthMode())) return;
  const week = getWeeklyReportWeek(new Date());
  const config = getWeeklyReportEventConfig();
  const baseUrl = await getOptionalEnvValue("BETTER_AUTH_URL");
  if (!week || !config || !baseUrl || !env.WEEKLY_REPORT_WORKFLOW) return;

  const workflow = env.WEEKLY_REPORT_WORKFLOW;
  const activeSinceIso = new Date(Date.now() - ACTIVE_WITHIN_MS).toISOString();

  for (let attempt = 0; attempt < MAX_WORKFLOW_ATTEMPTS; attempt++) {
    const id =
      attempt === 0
        ? `weekly-report-${week.weekStart}`
        : `weekly-report-${week.weekStart}-r${attempt}`;
    const status = await readWorkflowStatus(workflow, id);
    if (status === null) return;
    if (status === "missing") {
      await startWorkflow(
        workflow,
        { id, params: { week, activeSinceIso } },
        "weekly-report",
      );
      return;
    }
    if (isWorkflowActive(status) || status.status === "complete") return;
  }
}

/** Runs one Workflow step: claims up to `batchSize` eligible users after
 *  `afterUserId`, builds each project's Search Console summary once per batch,
 *  and emits paced `weekly_report_ready` Loops events. Loops itself enforces
 *  Product Updates list membership and global unsubscribe status. */
export async function processWeeklyReportBatch(input: {
  week: WeeklyReportWeek;
  activeSinceIso: string;
  afterUserId?: string;
  batchSize?: number;
}): Promise<WeeklyReportBatchResult> {
  const config = getWeeklyReportEventConfig();
  const baseUrl = await getOptionalEnvValue("BETTER_AUTH_URL");
  if (!config || !baseUrl) {
    return { nextCursor: null, candidates: 0, sent: 0, skipped: 0, failed: 0 };
  }

  const batchSize = input.batchSize ?? WEEKLY_REPORT_BATCH_SIZE;
  const candidates = await WeeklyReportRepository.listCandidates({
    weekStart: input.week.weekStart,
    activeSince: new Date(input.activeSinceIso),
    afterUserId: input.afterUserId,
    limit: batchSize,
  });
  if (candidates.length === 0) {
    return { nextCursor: null, candidates: 0, sent: 0, skipped: 0, failed: 0 };
  }

  const counts = {
    [WeeklyReportSendStatus.Sent]: 0,
    [WeeklyReportSendStatus.Skipped]: 0,
    [WeeklyReportSendStatus.Failed]: 0,
  };

  // Teammates on the same project share one GSC + rank + audit fetch per batch.
  const reportByProject = new Map<
    string,
    Promise<WeeklyReportEventProperties | null>
  >();
  const getProjectReport = (project: { id: string; name: string }) => {
    let pending = reportByProject.get(project.id);
    if (!pending) {
      pending = buildWeeklyReport({
        project,
        week: input.week,
        reportUrl: new URL(
          `/p/${project.id}/search-performance?range=last_7_days`,
          baseUrl,
        ).href,
        now: new Date(),
      });
      // Prevent unhandled rejection if a shared promise fails before a second
      // teammate awaits it.
      pending.catch(() => {});
      reportByProject.set(project.id, pending);
    }
    return pending;
  };

  const paceLoopsSend = createLoopsPacer();
  let nextIndex = 0;

  const worker = async () => {
    while (nextIndex < candidates.length) {
      const candidate = candidates[nextIndex++];
      if (
        !(await WeeklyReportRepository.claim(
          candidate.id,
          input.week.weekStart,
        ))
      ) {
        continue;
      }

      let projectId: string | null = null;
      let status: keyof typeof counts;
      try {
        const project = isGuestEmail(candidate.email)
          ? null
          : await findReportProject(candidate);
        projectId = project?.id ?? null;
        const report = project ? await getProjectReport(project) : null;
        // Re-check right before sending in case the user opted out in-app or
        // via a Loops webhook while the report was being fetched.
        const send =
          report !== null &&
          (await WeeklyReportRepository.hasProductUpdatesOptIn(candidate.id));
        if (send) {
          await paceLoopsSend(() =>
            sendWeeklyReportEvent({
              config,
              userId: candidate.id,
              email: candidate.email,
              idempotencyKey: `weekly_report:${candidate.id}:${input.week.weekStart}`,
              eventProperties: report,
            }),
          );
        }
        status = send
          ? WeeklyReportSendStatus.Sent
          : WeeklyReportSendStatus.Skipped;
      } catch (error) {
        // A revoked or expired Google grant (or a last-opened project without
        // Search Console) is the user's to fix, not a fault.
        if (
          error instanceof GscNotConnectedError ||
          isExpectedGrantFailure(error)
        ) {
          status = WeeklyReportSendStatus.Skipped;
        } else {
          status = WeeklyReportSendStatus.Failed;
          console.error("[weekly-report] report failed", {
            userId: candidate.id,
            projectId,
            error,
          });
        }
      }
      counts[status]++;
      await WeeklyReportRepository.finish({
        userId: candidate.id,
        weekStart: input.week.weekStart,
        projectId,
        status,
      });
    }
  };

  await Promise.all(
    Array.from(
      { length: Math.min(USER_CONCURRENCY, candidates.length) },
      worker,
    ),
  );

  const last = candidates[candidates.length - 1];
  return {
    nextCursor: candidates.length < batchSize ? null : last.id,
    candidates: candidates.length,
    sent: counts[WeeklyReportSendStatus.Sent],
    skipped: counts[WeeklyReportSendStatus.Skipped],
    failed: counts[WeeklyReportSendStatus.Failed],
  };
}

function createLoopsPacer() {
  let queue = Promise.resolve();
  let nextAllowedAt = 0;

  return function paceLoopsSend(
    send: () => Promise<{ rateLimitRemaining?: number | null }>,
  ) {
    const slot = queue.then(async () => {
      const waitMs = nextAllowedAt - Date.now();
      if (waitMs > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
      }
      const startedAt = Date.now();
      const result = await send();
      nextAllowedAt =
        result.rateLimitRemaining != null &&
        result.rateLimitRemaining <= LOW_HEADROOM_THRESHOLD
          ? Date.now() + LOW_HEADROOM_PAUSE_MS
          : startedAt + MIN_LOOPS_SEND_INTERVAL_MS;
    });
    queue = slot.catch(() => {});
    return slot;
  };
}

/** The project the user last opened, if they may still open it. Without one
 *  (they haven't opened a project since this shipped, or lost access), the
 *  most recently connected Search Console project they may open in their
 *  active organization. */
async function findReportProject(candidate: Candidate) {
  const memberships = await AuthRepository.listMembershipsForUser(candidate.id);
  const openable = (projectId: string, organizationId: string) => {
    const membership = memberships.find(
      (row) => row.organizationId === organizationId,
    );
    return membership
      ? getAccessibleProject(
          { userId: candidate.id, organizationId, role: membership.role },
          projectId,
        )
      : null;
  };

  if (candidate.lastProjectId) {
    const organizationId = await getProjectOrganizationId(
      candidate.lastProjectId,
    );
    const project =
      organizationId &&
      (await openable(candidate.lastProjectId, organizationId));
    if (project) return project;
  }

  const organizationId =
    memberships.find(
      (row) => row.organizationId === candidate.lastActiveOrganizationId,
    )?.organizationId ?? memberships[0]?.organizationId;
  if (!organizationId) return null;
  for (const { id } of await WeeklyReportRepository.listConnectedProjects(
    organizationId,
  )) {
    const project = await openable(id, organizationId);
    if (project) return project;
  }
  return null;
}
