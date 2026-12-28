import { runPromptBatch } from "@/server/features/ai-visibility/services/aiPromptAnswers";
import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { pgStep } from "./pgStep";
import { yieldingStep } from "./yieldingStep";
import {
  collectAiLiveBatch,
  collectAiRound,
  collectLateAiAnswers,
  postAiBatch,
  prepareAiRun,
} from "@/server/features/ai-visibility/services/aiVisibilityCollection";
import {
  finalizeAiRun,
  markAiRunFailed,
} from "@/server/features/ai-visibility/services/aiVisibilityRunOutcome";
import {
  settleAiRun,
  type AiPostedHold,
} from "@/server/features/ai-visibility/services/aiVisibilityBilling";
import { runPromptResearch } from "@/server/features/ai-visibility/services/aiPromptResearch";
import { runAiResearchSetup } from "@/server/features/ai-visibility/services/aiResearchKeywords";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { ChargeAt, queuedChargeAt } from "@/server/billing/searchCharges";
import { SEARCH_HOLD_TTL_MS } from "@/server/billing/search";
import type {
  LiveBatchInput,
  AiPendingTask,
  AiTaskBatch,
  AiTaskRef,
} from "@/server/features/ai-visibility/providers/search";
import {
  AI_SEARCH_ATTEMPTS,
  aiQueuedExtraMinutes,
} from "@/shared/ai-visibility";
import { describeError } from "@/server/lib/errors";

// One binding serves answer collection runs and the one-time research setup,
// so setup needs no new workflow infrastructure.
type AiVisibilityPayload = (
  | { runId: string; provider?: "cloro"; balances?: number[] }
  | { promptBatch: Parameters<typeof runPromptBatch>[0] }
  | { promptResearch: Parameters<typeof runPromptResearch>[0] }
  | { setupProjectId: string; runSeededTracking?: boolean }
) & {
  customer: BillingCustomerContext;
};

// Metered and paid steps run once: a retry could post (and bill) twice. The
// timeout leaves room for a credit hold and settle that each wait out an
// Autumn outage (untilAutumnAnswers).
const SINGLE_ATTEMPT = {
  retries: { limit: 0, delay: "1 second" as const },
  timeout: "5 minutes" as const,
};
// Steps that only read and write our own rows are free and safe to repeat, so
// an engine failure on one attempt does not fail the run.
const FREE_STEP = {
  retries: { limit: 2, delay: "10 seconds" as const },
  timeout: "2 minutes" as const,
};
// task_get is free and saving an answer replaces its evidence, so collect
// steps can retry.
const COLLECT_STEP = {
  retries: { limit: 2, delay: "10 seconds" as const },
  timeout: "5 minutes" as const,
};
// Live answers are billed per call, so a live step runs once too. It waits for
// up to 6 answers in parallel. Each retry runs in a separate step.
const LIVE_STEP = { ...SINGLE_ATTEMPT, timeout: "10 minutes" as const };
// Standard-queue answers usually arrive within minutes. Cumulative waits are
// 2 / 4 / 7 / 10 / 14 / 18 / 22 / 26 / 30 minutes; anything still missing then
// fails as not collected, until a late read finds it. Each sleep stays under 5
// minutes, like rank check's: the engine cancels an invocation idling in a
// longer sleep.
const POLL_INTERVALS = [
  "2 minutes",
  "2 minutes",
  "3 minutes",
  "3 minutes",
  "4 minutes",
  "4 minutes",
  "4 minutes",
  "4 minutes",
  "4 minutes",
] as const;
// A large run keeps polling past those while answers still arrive, for up to
// aiQueuedExtraMinutes.
const EXTRA_POLL_MINUTES = 4;
// Answers one read step covers: well inside its timeout and 1 MiB of output.
const ANSWERS_PER_READ = 500;
// After the run finishes, answers the provider has not returned yet are read
// every 30 minutes, so a provider delay fills the run in late without holding
// up the tracker. Reads stop an hour before the credit hold expires, which
// leaves time to settle it; the hold starts after the workflow does.
const LATE_READ_INTERVAL_MS = 30 * 60_000;
const LATE_READS_FOR_MS = SEARCH_HOLD_TTL_MS - 60 * 60_000;

export class AiVisibilityWorkflow extends WorkflowEntrypoint<
  Env,
  AiVisibilityPayload
> {
  async run(
    event: WorkflowEvent<AiVisibilityPayload>,
    engineStep: WorkflowStep,
  ) {
    const step = yieldingStep(engineStep);
    const { payload } = event;
    if ("promptBatch" in payload)
      return pgStep(step, "prompt-batch", LIVE_STEP, () =>
        runPromptBatch(payload.promptBatch, payload.customer),
      );
    if ("promptResearch" in payload) {
      // Only a checkpoint confirming no paid work started can loop.
      for (let attempt = 0; ; attempt++) {
        const name = attempt ? `prompt-research-${attempt}` : "prompt-research";
        const result = await pgStep(step, name, LIVE_STEP, () =>
          runPromptResearch(
            payload.promptResearch,
            payload.customer,
            event.instanceId,
          ),
        );
        if (result !== null) return result;
        await step.sleep(`wait-${name}`, "5 seconds");
      }
    }
    if ("setupProjectId" in payload)
      // No retries: each attempt is a paid model call. The user can retry.
      return pgStep(
        step,
        "research-setup",
        { retries: { limit: 0, delay: "1 second" }, timeout: "5 minutes" },
        () =>
          runAiResearchSetup(
            { projectId: payload.setupProjectId },
            payload.customer,
            { runSeededTracking: payload.runSeededTracking },
          ),
      );
    const { runId, customer } = payload;
    let pending: AiPendingTask[] = [];
    // Paid submissions and free reads checkpoint their charges separately.
    const holds: AiPostedHold[] = [];
    // Restore final costs by task ID across regular and late reads.
    const taskCosts: Record<string, number> = {};
    const recordCosts = (round: {
      taskCosts?: Record<string, number>;
      cloroCosts?: Record<string, number>;
    }) => {
      // Earlier workflow checkpoints stored only Cloro costs under this name.
      Object.assign(taskCosts, round.taskCosts ?? round.cloroCosts);
    };
    let plan: Awaited<ReturnType<typeof prepareAiRun>>;
    const live = (name: string, batch: LiveBatchInput<AiTaskRef>) =>
      collectAiLiveBatch(
        (attempt, run) =>
          pgStep(
            step,
            attempt === 1 ? name : `${name}-retry-${attempt - 1}`,
            LIVE_STEP,
            run,
          ),
        runId,
        customer,
        plan.market,
        batch,
      );
    // Each paid retry has its own durable step. Checkpoint accepted receipts
    // and their holds before submitting just the rejected prompts again.
    const post = async (name: string, batch: AiTaskBatch<AiTaskRef>) => {
      let next: AiTaskBatch<AiTaskRef> | undefined = batch;
      for (let index = 0; next; index++) {
        const current: AiTaskBatch<AiTaskRef> = next;
        const reservation = current.holdLockId
          ? holds.find((item) => item.hold.lockId === current.holdLockId)
          : undefined;
        const label = index ? `${name}-retry-${index}` : name;
        const posted: Awaited<ReturnType<typeof postAiBatch>> = await pgStep(
          step,
          label,
          SINGLE_ATTEMPT,
          () => postAiBatch(runId, customer, plan.market, current, reservation),
        );
        // Older paid steps returned just a list of tasks.
        if (Array.isArray(posted)) {
          pending.push(...posted);
          return;
        }
        if (posted.hold) {
          if (reservation) {
            reservation.tasks.push(...posted.hold.tasks);
            if (reservation.postedCostUsd !== undefined)
              reservation.postedCostUsd += posted.hold.postedCostUsd;
          } else {
            const saved = { ...posted.hold, tasks: [...posted.hold.tasks] };
            // Older checkpoints identified Cloro by its credit feature and
            // omitted billing metadata on DataForSEO reservations.
            if (!saved.provider) {
              saved.provider = saved.creditFeature ? "cloro" : "dataforseo";
              saved.chargeAt = queuedChargeAt[saved.provider];
              saved.creditFeature = "ai_prompt_responses";
            }
            holds.push(saved);
          }
        }
        pending.push(...posted.pending);
        next = posted.retry;
      }
    };
    const settle = async (name = "settle") => {
      const posted = holds.splice(0);
      if (posted.length === 0) return;
      try {
        // Safe to retry: Autumn settles a hold once, then forgets its lock.
        await pgStep(step, name, FREE_STEP, () =>
          settleAiRun(runId, customer, posted, taskCosts),
        );
      } catch (error) {
        // A hold left open expires at its TTL without charging.
        console.error(
          `[ai-visibility] ${runId} settle failed: ${describeError(error)}`,
          error,
        );
      }
    };
    const markFailed = async (error: unknown) => {
      await settle();
      await pgStep(step, "mark-failed", FREE_STEP, () =>
        markAiRunFailed(runId),
      );
      throw error;
    };
    const failRun = (error: unknown) => {
      console.error(
        `[ai-visibility] ${runId} failed: ${describeError(error)}`,
        error,
      );
      return markFailed(error);
    };
    // A plan an older deploy saved has no answer count. Its reads took every
    // answer in one step, and replaying them must find the same steps.
    const readParts = (name: string) => {
      const size = plan.answers === undefined ? Infinity : ANSWERS_PER_READ;
      const parts: { name: string; tasks: AiPendingTask[] }[] = [];
      for (let i = 0; i < pending.length; i += size)
        parts.push({
          name: i ? `${name}-part-${i / size}` : name,
          tasks: pending.slice(i, i + size),
        });
      return parts;
    };
    // Reads the pending answers once, then posts each retryable answer
    // again in its own step, since a post is billed. The read
    // steps are `read-*`, not the older `collect-*`: a run in flight across a
    // deploy must not replay a `collect-*` output, which had another shape.
    const collect = async (name: string, canRetry: boolean) => {
      const remaining: AiPendingTask[] = [];
      const retry: AiTaskBatch<AiTaskRef>[] = [];
      for (const part of readParts(`read-${name}`)) {
        try {
          const round = await pgStep(step, part.name, COLLECT_STEP, () =>
            collectAiRound(runId, part.tasks, canRetry),
          );
          remaining.push(...round.pending);
          retry.push(...round.retry);
          recordCosts(round);
        } catch (error) {
          // Posted tasks keep their credit hold; poll them again next round.
          remaining.push(...part.tasks);
          console.warn(
            `[ai-visibility] ${runId} ${part.name}: ${describeError(error)}`,
          );
        }
      }
      pending = remaining;
      const before = pending.length;
      for (const [index, batch] of retry.entries()) {
        try {
          await post(`repost-${name}-${index}`, batch);
        } catch (error) {
          // Its answers fail at finalize.
          console.warn(
            `[ai-visibility] ${runId} repost-${name}: ${describeError(error)}`,
          );
        }
      }
      return pending.length > before;
    };
    try {
      plan = await pgStep(step, "prepare", FREE_STEP, () =>
        prepareAiRun(runId, payload.provider, payload.balances),
      );
    } catch (error) {
      return failRun(error);
    }
    // A batch whose step fails, on the engine's own error or a timeout, leaves
    // its answers pending for finalize to fail. The other batches still run,
    // so the run keeps every answer it got.
    if (plan.live)
      // Live runs save each live batch as it returns, so nothing is left
      // pending to poll.
      for (const [index, tasks] of plan.batches.entries())
        try {
          await live(`live-${index}`, tasks);
        } catch (error) {
          console.warn(
            `[ai-visibility] ${runId} live-${index}: ${describeError(error)}`,
          );
        }
    else
      for (const [index, batch] of plan.batches.entries())
        try {
          await post(`post-${index}`, batch);
        } catch (error) {
          console.warn(
            `[ai-visibility] ${runId} post-${index}: ${describeError(error)}`,
          );
        }
    // Claude and Perplexity answers come from the model API on every run.
    // Queued answers process meanwhile, and each model batch is followed by
    // one free read of them.
    for (const [index, batch] of plan.modelBatches.entries()) {
      try {
        await live(`model-${index}`, batch);
      } catch (error) {
        // Its unsaved answers fail at finalize; the other batches continue.
        console.warn(
          `[ai-visibility] ${runId} model-${index}: ${describeError(error)}`,
        );
      }
      if (pending.length) await collect(`model-${index}`, true);
    }
    // A replacement posted at the end of the normal window needs its own
    // read. Extend only when a new receipt arrives, at most once per retry, or
    // while a large run's answers are still arriving.
    let rounds: number = POLL_INTERVALS.length;
    const windowRounds =
      rounds +
      Math.ceil(aiQueuedExtraMinutes(plan.answers ?? 0) / EXTRA_POLL_MINUTES);
    const maxRounds = windowRounds + AI_SEARCH_ATTEMPTS - 1;
    for (let round = 0; round < rounds && pending.length > 0; round++) {
      try {
        await step.sleep(
          `wait-${round}`,
          POLL_INTERVALS[round] ?? `${EXTRA_POLL_MINUTES} minutes`,
        );
      } catch (error) {
        // The engine cancels an invocation idling in a long sleep, which
        // rejects it here, then resumes the instance on wake. That interrupt
        // never runs mark-failed, so only a real failure fails the run. Don't
        // log it as one.
        return markFailed(error);
      }
      const before = pending.length;
      const replaced = await collect(`${round}`, round + 1 < maxRounds);
      const arriving = pending.length < before && rounds < windowRounds;
      if ((replaced || arriving) && round + 1 === rounds && rounds < maxRounds)
        rounds++;
    }
    // When every cost is final at submission, late reads need no open hold.
    if (
      holds.every(
        (h) =>
          h.chargeAt === ChargeAt.Submission && h.postedCostUsd !== undefined,
      )
    )
      await settle("settle-submissions");
    let finishedAt: number;
    try {
      finishedAt = await pgStep(step, "finalize", FREE_STEP, async () => {
        await finalizeAiRun(runId);
        return Date.now();
      });
    } catch (error) {
      return failRun(error);
    }
    const lateUntil = event.timestamp.getTime() + LATE_READS_FOR_MS;
    for (let round = 1; pending.length > 0; round++) {
      const wakeAt = finishedAt + round * LATE_READ_INTERVAL_MS;
      if (wakeAt > lateUntil) break;
      // Uncaught: the engine cancels an invocation idling this long and
      // resumes the instance on wake, so the rejection is no failure, and
      // settling here would charge before late answers arrive.
      await step.sleepUntil(`late-wait-${round}`, wakeAt);
      const missing: AiPendingTask[] = [];
      for (const part of readParts(`late-${round}`)) {
        try {
          const late = await pgStep(step, part.name, COLLECT_STEP, () =>
            collectLateAiAnswers(runId, part.tasks),
          );
          // Earlier workflow checkpoints contain just the remaining tasks.
          if (Array.isArray(late)) missing.push(...late);
          else {
            missing.push(...late.pending);
            recordCosts(late);
          }
        } catch (error) {
          // Read again next round.
          missing.push(...part.tasks);
          console.warn(
            `[ai-visibility] ${runId} ${part.name}: ${describeError(error)}`,
          );
        }
      }
      pending = missing;
    }
    await settle();
  }
}
