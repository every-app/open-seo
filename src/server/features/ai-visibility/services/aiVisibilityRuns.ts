import { env } from "cloudflare:workers";
import { ProjectContextRepository } from "@/server/features/project-context/repositories/ProjectContextRepository";
import { sum } from "remeda";
import {
  AiVisibilityRepository as repo,
  type ConfigurationRows,
  type RunRow,
} from "../repositories/AiVisibilityRepository";
import { AI_ANSWER_FAILURES, AiVisibilityError } from "./aiVisibilityErrors";
import { aiScope } from "./aiVisibilityConfiguration";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import {
  getOrCreateOrganizationCustomer,
  getUsageCreditsRemaining,
  type BillingCustomerContext,
} from "@/server/billing/subscription";
import { AppError } from "@/server/lib/errors";
import { sendCreditsExhaustedEvent } from "@/server/email/onboarding-drip";
import {
  aiMoney,
  aiRunIsQueued,
  ownBrandName,
  type AiRun,
} from "@/shared/ai-visibility";
import type { RunAiCheckInput } from "@/types/schemas/ai-visibility";
import { requireConfiguration } from "./aiVisibilityMutation";
import { aiPromptIsBranded } from "./aiVisibilityMatching";
import { aiRunView } from "./aiVisibilityResults";
import { aiCostForAnswers, aiProvider } from "./aiVisibilityCost";
import { hasDataforseoAccess } from "@/server/lib/provider-access";
import {
  isWorkflowActive,
  readWorkflowStatus,
  startWorkflow,
  STUCK_RUN_AFTER_MS,
  terminateStuckWorkflow,
} from "@/server/lib/startWorkflow";

const STARTUP_GRACE_MS = 60_000;

/**
 * Why an active run's workflow is no longer collecting it, or null while it
 * is. The workflow instance id is the run id, like rank checks. A run active
 * for too long is stuck, even if its workflow still reports running.
 */
async function staleRunReason(run: RunRow): Promise<string | null> {
  if (run.status !== "queued" && run.status !== "running") return null;
  const status = await readWorkflowStatus(env.AI_VISIBILITY_WORKFLOW, run.id);
  const ageMs = Date.now() - Date.parse(run.createdAt);
  // A failed lookup says nothing about the workflow: treat it as still active.
  if (status === null || (status !== "missing" && isWorkflowActive(status))) {
    if (ageMs < STUCK_RUN_AFTER_MS) return null;
    console.warn(`[ai-visibility] ${run.id} workflow stuck`);
    return AI_ANSWER_FAILURES.stopped;
  }
  if (ageMs < STARTUP_GRACE_MS) return null;
  if (status === "missing") return AI_ANSWER_FAILURES.stoppedBeforeStart;
  console.warn(`[ai-visibility] ${run.id} workflow stopped (${status.status})`);
  return AI_ANSWER_FAILURES.stopped;
}

/** Fails a run and its unfinished answers. Safe on a finished run. */
export async function failAiRun(runId: string, error: string) {
  const run = await repo.getRunInternal(runId);
  if (!run || (run.status !== "queued" && run.status !== "running")) return;
  await repo.failPendingObservations(runId, error);
  await repo.updateActiveRun(runId, {
    status: "failed",
    completedAt: new Date().toISOString(),
  });
}

/** Fails an active run whose workflow has stopped, so it never blocks the tracker. */
export async function reconcileAiRun(run: RunRow): Promise<RunRow> {
  const reason = await staleRunReason(run);
  if (!reason) return run;
  // A stuck instance may still be running: stop it so it posts no more calls.
  await terminateStuckWorkflow(env.AI_VISIBILITY_WORKFLOW, run.id);
  await failAiRun(run.id, reason);
  return (await repo.getRunInternal(run.id)) ?? run;
}

export async function startRun(
  config: ConfigurationRows,
  trigger: RunRow["trigger"],
  billing: BillingCustomerContext,
  {
    promptIds,
    maxCostUsd,
    onApproved,
  }: {
    promptIds?: string[];
    maxCostUsd?: number;
    onApproved?: () => Promise<void>;
  } = {},
): Promise<AiRun> {
  if (!(await hasDataforseoAccess()))
    throw new AiVisibilityError(
      "PROVIDER_NOT_CONFIGURED",
      "An operator must configure DATAFORSEO_API_KEY before collection. Your saved tracker remains available.",
    );
  const [project, brandPatterns] = await Promise.all([
    repo.getProject(config.tracker.projectId),
    ProjectContextRepository.listBrandPatterns(config.tracker.projectId),
  ]);
  if (
    !project?.domain ||
    project.archivedAt ||
    project.organizationId !== billing.organizationId
  )
    throw new AiVisibilityError(
      "PROJECT_NOT_FOUND",
      "The selected project is not available for collection.",
    );
  const scope = aiScope(config, promptIds);
  if (!scope.prompts.length || !scope.engines.length)
    throw new AiVisibilityError(
      "NO_ACTIVE_PROMPTS",
      "Add or unpause prompts before starting a check.",
    );
  const mode = aiRunIsQueued(
    trigger,
    scope.prompts.length * scope.engines.length,
  )
    ? "queued"
    : "live";
  const provider = await aiProvider(scope.engines, config.tracker, mode, {
    scheduledRun: trigger === "scheduled",
  });
  const hosted = await isHostedServerAuthMode();
  const { costUsd, costCredits: required } = aiCostForAnswers(
    scope.engines,
    scope.prompts.length,
    hosted,
    mode,
    provider,
  );
  if (
    maxCostUsd !== undefined &&
    Math.round(costUsd * 1e6) > Math.round(maxCostUsd * 1e6)
  )
    throw new AiVisibilityError(
      "COST_LIMIT_EXCEEDED",
      `This check now costs ${aiMoney(costUsd)}, more than the approved maximum. Review the new estimate before running it.`,
    );
  await onApproved?.();
  let balances: number[] | undefined;
  if (hosted) {
    // getOrCreate: an org's first check can come before its Autumn customer.
    const { id } = await getOrCreateOrganizationCustomer(billing);
    const credits = await getUsageCreditsRemaining(id);
    // Clamp at 0: research setup can overdraw monthly credits, and top-up
    // credits still pay for the check.
    balances = [credits.monthlyRemaining, credits.topupRemaining].map((left) =>
      Math.max(left, 0),
    );
    if (sum(balances) < required) {
      await repo.updateTracker(config.tracker.id, {
        lastSkipReason: "INSUFFICIENT_CREDITS",
      });
      await sendCreditsExhaustedEvent(billing);
      throw new AppError(
        "INSUFFICIENT_CREDITS",
        "Not enough credits for this AI visibility check.",
      );
    }
  }
  const own = {
    name: ownBrandName(project),
    domain: project.domain,
    brandPatterns,
  };
  // Two attempts: once normally, once after failing a stale blocker.
  for (let attempt = 0; attempt < 2; attempt++) {
    const id = crypto.randomUUID();
    try {
      await repo.createRun(
        {
          id,
          trackerId: config.tracker.id,
          projectId: project.id,
          trigger,
          locationCode: config.tracker.locationCode,
          languageCode: config.tracker.languageCode,
          brandPatterns: brandPatterns.length ? brandPatterns : null,
          createdAt: new Date().toISOString(),
        },
        scope.prompts.flatMap((prompt) => {
          const branded = aiPromptIsBranded(prompt.text, own);
          return scope.engines.map((engine) => ({
            id: crypto.randomUUID(),
            runId: id,
            promptId: prompt.id,
            engine,
            excludeFromMetrics: prompt.excludeFromMetrics,
            branded,
          }));
        }),
      );
    } catch (error) {
      // The one-active-run index rejected the insert, or it truly failed.
      const blocker = await repo.getActiveRun(config.tracker.id);
      if (!blocker) throw error;
      if (attempt === 0 && (await reconcileAiRun(blocker)).status === "failed")
        continue;
      throw new AiVisibilityError(
        "RUN_IN_PROGRESS",
        "A check is already collecting answers. Read that run instead of starting another; this check was not started or charged.",
        blocker.id,
      );
    }
    // A check is now running, so whatever stopped the last one is over.
    await repo.updateTracker(config.tracker.id, { lastSkipReason: null });
    try {
      await startWorkflow(
        env.AI_VISIBILITY_WORKFLOW,
        {
          id,
          // Only the billing fields: the request context is not serializable.
          params: {
            runId: id,
            ...(provider === "cloro" ? { provider } : {}),
            balances,
            customer: {
              organizationId: billing.organizationId,
              userId: billing.userId,
              userEmail: billing.userEmail,
              projectId: project.id,
            },
          },
        },
        "AI visibility check",
      );
    } catch (error) {
      await failAiRun(id, AI_ANSWER_FAILURES.notStarted);
      throw error;
    }
    return getRun({ projectId: project.id, runId: id });
  }
  throw new AiVisibilityError(
    "RUN_IN_PROGRESS",
    "A check is already collecting answers. Try again shortly.",
  );
}

export async function runCheck(
  input: RunAiCheckInput,
  billing: BillingCustomerContext,
): Promise<AiRun> {
  const config = await requireConfiguration(input.projectId);
  return startRun(config, "manual", billing, input);
}

export async function getRun(input: {
  projectId: string;
  runId: string;
}): Promise<AiRun> {
  const found = await repo.getRun(input.projectId, input.runId);
  if (!found)
    throw new AiVisibilityError(
      "RUN_NOT_FOUND",
      "This run is not available in the selected project.",
    );
  const run = await reconcileAiRun(found);
  return aiRunView(run, await repo.countOutcomes([run.id]));
}
