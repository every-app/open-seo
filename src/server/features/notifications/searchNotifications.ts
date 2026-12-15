import {
  and,
  eq,
  exists,
  gt,
  gte,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db";
import { runBatch } from "@/db/runBatch";
import {
  gscConnections,
  member,
  memberProjects,
  session,
  notifications,
  projects,
  searchNotificationState as state,
} from "@/db/schema";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { GscApiError } from "@/server/lib/gscErrors";
import {
  dateInTimeZone,
  startOfDayMs,
} from "@/server/features/analytics/analyticsDates";
import { connectorIsMember } from "@/server/features/google/connectorIsMember";
import {
  GscService,
  GscNotConnectedError,
  isExpectedGrantFailure,
} from "@/server/features/gsc/services/GscService";
import { GSC_DATA_LAG_DAYS } from "@/server/features/gsc/searchAnalytics";
import {
  readWorkflowStatus,
  startWorkflow,
  isWorkflowActive,
} from "@/server/lib/startWorkflow";
import { isGscPlatformProperty } from "@/shared/gsc";
import { shiftSearchDate } from "@/shared/notifications";
import { compareSearchWeeks } from "./searchChanges";

const MAX_ATTEMPTS = 3;
const SEARCH_TIME_ZONE = "America/Los_Angeles";

// Only a deliberately shortened run returns a cursor. Give the untouched
// tail priority tomorrow without a new queue or a separate cursor table.
async function previousCursor(
  workflow: Env["SEARCH_NOTIFICATIONS_WORKFLOW"],
  endDate: string,
) {
  const yesterday = shiftSearchDate(endDate, -1);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const status = await readWorkflowStatus(
      workflow,
      `search-notifications-${yesterday}-${attempt}`,
    );
    if (status === null) return null;
    if (status === "missing") return;
    if (status.status === "complete")
      return typeof status.output === "string" ? status.output : undefined;
  }
}

export async function enqueueSearchNotifications(
  env: Pick<Env, "SEARCH_NOTIFICATIONS_WORKFLOW">,
  now: Date,
) {
  // The midnight tick queues the 12:01 AM Pacific run. Later ticks can
  // recover a missed dispatch for three hours without shifting its deadline.
  const today = dateInTimeZone(now, SEARCH_TIME_ZONE);
  const midnight = startOfDayMs(today, SEARCH_TIME_ZONE);
  if (now.getTime() - midnight >= 3 * 60 * 60_000) return;
  const scheduledAt = midnight + 60_000;
  const endDate = shiftSearchDate(today, -GSC_DATA_LAG_DAYS);
  const workflow = env.SEARCH_NOTIFICATIONS_WORKFLOW;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const id = `search-notifications-${endDate}-${attempt}`;
    const status = await readWorkflowStatus(workflow, id);
    if (status === null) return;
    if (status === "missing") {
      const resumeAfter = await previousCursor(workflow, endDate);
      // A failed status lookup can hide unfinished work. Retry on the next tick.
      if (resumeAfter === null) return;
      await startWorkflow(
        workflow,
        {
          id,
          params: { endDate, scheduledAt, resumeAfter },
        },
        "search-notifications",
      );
      return;
    }
    if (isWorkflowActive(status) || status.status === "complete") return;
  }
}

const BATCH_SIZE = 24;
const CATCH_UP_DAYS = 3;
const ACTIVE_WINDOW_MS = 7 * 24 * 60 * 60_000;

// Like weekly reports, use a recent signed-in session as the activity signal.
// A teammate with access counts even if the connector has stopped visiting.
function hasRecentViewer(since: Date) {
  const roles = sql`',' || replace(${member.role}, ', ', ',') || ','`;
  return exists(
    db
      .select({ id: member.id })
      .from(member)
      .innerJoin(session, eq(session.userId, member.userId))
      .where(
        and(
          eq(member.organizationId, gscConnections.organizationId),
          gte(session.updatedAt, since),
          or(
            like(roles, "%,owner,%"),
            like(roles, "%,admin,%"),
            exists(
              db
                .select({ id: memberProjects.projectId })
                .from(memberProjects)
                .where(
                  and(
                    eq(memberProjects.memberId, member.id),
                    eq(memberProjects.projectId, gscConnections.projectId),
                  ),
                ),
            ),
          ),
        ),
      ),
  );
}

async function candidates(
  endDate: string,
  after: string | undefined,
  scheduledAt: number,
  through?: string,
) {
  // A scalar lookup by project PK keeps Postgres on the ordered connection
  // index. Joining both tenant keys made it hash the full membership table
  // and sort all matches again for every page.
  const liveProject = db
    .select({ id: projects.id })
    .from(projects)
    .where(
      and(
        eq(projects.id, gscConnections.projectId),
        eq(projects.organizationId, gscConnections.organizationId),
        isNull(projects.archivedAt),
        await connectorIsMember(gscConnections),
      ),
    );
  const hosted = await isHostedServerAuthMode();
  return db
    .select({
      connectionId: gscConnections.id,
      projectId: gscConnections.projectId,
      siteUrl: gscConnections.siteUrl,
      checkpoint: state,
    })
    .from(gscConnections)
    .leftJoin(state, eq(state.connectionId, gscConnections.id))
    .where(
      and(
        isNotNull(liveProject),
        hosted
          ? hasRecentViewer(new Date(scheduledAt - ACTIVE_WINDOW_MS))
          : undefined,
        after ? gt(gscConnections.id, after) : undefined,
        through ? lte(gscConnections.id, through) : undefined,
        or(isNull(state.endDate), lt(state.endDate, endDate)),
      ),
    )
    .orderBy(gscConnections.id)
    .limit(BATCH_SIZE);
}

async function checkProject(
  {
    connectionId,
    projectId,
    siteUrl,
    checkpoint,
  }: Awaited<ReturnType<typeof candidates>>[number],
  endDate: string,
) {
  if (isGscPlatformProperty(siteUrl)) return;
  // A final date can arrive after a scheduled check. Cover its full four
  // weeks in the same request, without replaying an entire disconnected period.
  const earliest = shiftSearchDate(endDate, -CATCH_UP_DAYS);
  const first =
    checkpoint && checkpoint.endDate >= earliest
      ? shiftSearchDate(checkpoint.endDate, 1)
      : earliest;
  const report = await GscService.getPerformance({
    projectId,
    dimensions: ["date"],
    type: "web",
    dataState: "final",
    startDate: shiftSearchDate(first, -27),
    endDate,
    rowLimit: 28 + CATCH_UP_DAYS,
  });
  if (report.siteUrl !== siteUrl) return;
  let latest: Omit<typeof state.$inferSelect, "connectionId"> | undefined;
  const events: (typeof notifications.$inferInsert)[] = [];
  // Start new connections at the latest available comparison. For an
  // existing checkpoint process eligible dates oldest first.
  const step = checkpoint ? 1 : -1;
  for (
    let day = checkpoint ? first : endDate;
    day >= first && day <= endDate;
    day = shiftSearchDate(day, step)
  ) {
    const result = compareSearchWeeks(report.rows, day, latest ?? checkpoint);
    if (!result) continue;
    latest = result.checkpoint;
    if (result.event)
      events.push({
        id: crypto.randomUUID(),
        projectId,
        connectionId,
        ...result.event,
        createdAt: new Date().toISOString(),
      });
    if (!checkpoint) break;
  }
  if (!latest) return;
  const next = latest;
  await runBatch((tx) => [
    tx
      .insert(state)
      .values({ connectionId, ...next })
      .onConflictDoUpdate({
        target: state.connectionId,
        set: next,
        setWhere: lt(state.endDate, next.endDate),
      }),
    ...(events.length
      ? [tx.insert(notifications).values(events).onConflictDoNothing()]
      : []),
  ]);
  return events.length;
}

export enum SearchQuota {
  Daily = "daily",
  Temporary = "temporary",
}

function quotaError(error: unknown) {
  if (!(error instanceof GscApiError)) return;
  if (error.status === 429) return SearchQuota.Temporary;
  if (error.status !== 403) return;
  const body = error.body ?? "";
  if (/dailyLimitExceeded/i.test(body)) return SearchQuota.Daily;
  if (/quotaExceeded|limitExceeded|RESOURCE_EXHAUSTED/i.test(body))
    return SearchQuota.Temporary;
}

export async function processSearchBatch(
  endDate: string,
  after: string | undefined,
  scheduledAt: number,
  through?: string,
) {
  // Leave room for a final token refresh and a 60s Google timeout inside
  // the five-minute step. Continue from the last claimed connection.
  const stopStartingAt = Date.now() + 3 * 60_000;
  const batch = await candidates(endDate, after, scheduledAt, through);
  const stats = { checked: 0, advanced: 0, events: 0, failed: 0 };
  let quota: SearchQuota | null = null;
  const worker = async () => {
    while (stats.checked < batch.length && !quota) {
      if (stats.checked > 0 && Date.now() >= stopStartingAt) break;
      const item = batch[stats.checked++];
      try {
        const emitted = await checkProject(item, endDate);
        if (emitted !== undefined) {
          stats.advanced++;
          stats.events += emitted;
        }
      } catch (error) {
        const limit = quotaError(error);
        if (limit) {
          if (quota !== SearchQuota.Daily) quota = limit;
        } else if (
          !(error instanceof GscNotConnectedError) &&
          !isExpectedGrantFailure(error)
        ) {
          stats.failed++;
          console.error(
            "Search notification check failed",
            item.connectionId,
            error instanceof Error ? error.name : "unknown",
          );
        }
      }
    }
  };
  // Let the next site start when any slot opens, without waiting on a straggler.
  await Promise.all([worker(), worker(), worker()]);
  return {
    lastClaimed: batch[stats.checked - 1]?.connectionId ?? null,
    more: stats.checked < batch.length || batch.length === BATCH_SIZE,
    ...stats,
    quota,
  };
}
