import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import {
  collectLocalQueuedRound,
  failLocalPoints,
  finalizeLocalCheck,
  postLocalQueuedBatch,
  prepareLocalCheck,
  searchLocalPoints,
  type LocalPendingTask,
} from "@/server/features/local-seo/services/localSeoCollection";
import { recordScheduledSkipReason } from "@/server/features/local-seo/repositories/localScheduleQueries";
import { pgStep } from "./pgStep";
import { yieldingStep } from "./yieldingStep";
import { describeError } from "@/server/lib/errors";
import { LocalCheckTrigger } from "@/shared/local-seo";
import { MAX_TASKS_PER_POST } from "@/shared/rank-tracking";

const OUT_OF_CREDITS_ERROR =
  "Not enough credits to finish this scheduled check.";

// Chunk each poll round so progress checkpoints incrementally and no step
// approaches the 5-minute timeout (<= 32 chunks/round, <= 475 steps across all
// 14 rounds for a 500-point tracker, well under Workflows' 1,024-step cap).
// HTTP 5xx retries are disabled on task_get since the next poll round retries.
// Like manual local checks, rank checks, and AI visibility, Cloudflare
// deployments running > 50 searches per check use Workers Paid (1M subrequests
// per run; see deploy/alchemy/alchemy.run.ts and docs/SELF_HOSTING_CLOUDFLARE.md).
const COLLECT_CHUNK_SIZE = 16;

type LocalRankPayload = {
  checkId: string;
  customer: BillingCustomerContext;
};
// Room for a credit hold and settle that each wait out an Autumn outage
// (untilAutumnAnswers) around the searches.
const ONCE = {
  retries: { limit: 0, delay: "1 second" as const },
  timeout: "5 minutes" as const,
};
// task_get is free and savePoint is conflict-safe, so poll rounds can retry.
const COLLECT_STEP = {
  retries: { limit: 2, delay: "10 seconds" as const },
  timeout: "5 minutes" as const,
};
// A Worker keeps six outbound connections open at once, so one step's live
// searches run in a single wave (~3-5 s each).
const SEARCHES_PER_STEP = 6;
// Standard-queue Maps tasks usually finish within ~5 minutes (45 min target).
// Each sleep stays <= 4 minutes so the engine doesn't cancel an idling
// invocation, totaling 50 minutes before finalizing any stragglers.
const QUEUED_POLL_INTERVALS = [
  "2 minutes",
  "2 minutes",
  "3 minutes",
  "3 minutes",
  "4 minutes",
  "4 minutes",
  "4 minutes",
  "4 minutes",
  "4 minutes",
  "4 minutes",
  "4 minutes",
  "4 minutes",
  "4 minutes",
  "4 minutes",
] as const;

type PreparedCheck = Awaited<ReturnType<typeof prepareLocalCheck>>;

async function pollLocalTasks(
  step: WorkflowStep,
  checkId: string,
  tracker: PreparedCheck["tracker"],
  pending: LocalPendingTask[],
) {
  for (
    let round = 0;
    round < QUEUED_POLL_INTERVALS.length && pending.length > 0;
    round++
  ) {
    await step.sleep(`wait-${round}`, QUEUED_POLL_INTERVALS[round]);
    const nextPending: LocalPendingTask[] = [];
    for (let i = 0; i < pending.length; i += COLLECT_CHUNK_SIZE) {
      const chunk = pending.slice(i, i + COLLECT_CHUNK_SIZE);
      try {
        const remaining = await pgStep(
          step,
          `collect-${round}-${i}`,
          COLLECT_STEP,
          () => collectLocalQueuedRound(tracker, chunk),
        );
        nextPending.push(...remaining);
      } catch (error) {
        // Keep only this chunk for the next round; earlier chunks' progress
        // is already checkpointed.
        console.warn(
          `[local-seo] scheduled check ${checkId} collect-${round}-${i}: ${describeError(error)}`,
        );
        nextPending.push(...chunk);
      }
    }
    pending = nextPending;
  }
}

async function runLiveSearches(
  step: WorkflowStep,
  plans: PreparedCheck["plans"],
  customer: BillingCustomerContext,
) {
  for (const plan of plans) {
    for (
      let offset = 0;
      offset < plan.points.length;
      offset += SEARCHES_PER_STEP
    ) {
      const points = plan.points.slice(offset, offset + SEARCHES_PER_STEP);
      try {
        // Paid searches run once; a failed step fails its points instead
        // of buying the same searches again.
        await pgStep(step, `search-${plan.scanId}-${offset}`, ONCE, () =>
          searchLocalPoints(plan, points, customer),
        );
      } catch (error) {
        console.error(
          `[local-seo] keyword ${plan.scanId} points ${offset}+ failed:`,
          error,
        );
        await pgStep(step, `fail-${plan.scanId}-${offset}`, undefined, () =>
          failLocalPoints(points),
        );
      }
    }
  }
}

export class LocalRankWorkflow extends WorkflowEntrypoint<
  Env,
  LocalRankPayload
> {
  async run(event: WorkflowEvent<LocalRankPayload>, engineStep: WorkflowStep) {
    const step = yieldingStep(engineStep);
    const { checkId, customer } = event.payload;
    const projectId = customer.projectId;
    if (!projectId) return;

    const postFailedPointIds: string[] = [];
    const creditFailedPoints: { id: string }[] = [];
    const finalize = async (error?: string) => {
      // Record known rejections before timing out searches still in the queue.
      if (postFailedPointIds.length)
        await failLocalPoints(postFailedPointIds.map((id) => ({ id })));
      if (!creditFailedPoints.length)
        return finalizeLocalCheck(projectId, checkId, error);

      // Both completion paths distinguish unsubmitted points from paid
      // searches that timed out, even if recording the skip failed.
      await failLocalPoints(creditFailedPoints, OUT_OF_CREDITS_ERROR);
      return finalizeLocalCheck(projectId, checkId, OUT_OF_CREDITS_ERROR, {
        preservePendingTimeout: true,
      });
    };

    try {
      const prepared = await pgStep(step, "prepare", undefined, () =>
        prepareLocalCheck(projectId, checkId),
      );

      if (prepared.trigger === LocalCheckTrigger.Scheduled) {
        const allPoints = prepared.plans.flatMap((plan) =>
          plan.points.map((point) => ({
            pointId: point.id,
            scanId: plan.scanId,
            keyword: plan.keyword,
            latitude: point.latitude,
            longitude: point.longitude,
          })),
        );
        const pending: LocalPendingTask[] = [];
        for (
          let offset = 0;
          offset < allPoints.length;
          offset += MAX_TASKS_PER_POST
        ) {
          const batch = allPoints.slice(offset, offset + MAX_TASKS_PER_POST);
          let posted;
          try {
            // Paid task_post runs once with no DB writes; failed/rejected points
            // are recorded after polling so DB errors can never abort collection
            // of already-paid tasks.
            posted = await pgStep(step, `post-${offset}`, ONCE, () =>
              postLocalQueuedBatch(prepared.tracker, batch, customer),
            );
          } catch (error) {
            console.error(
              `[local-seo] scheduled check ${checkId} post ${offset}+ failed:`,
              error,
            );
            postFailedPointIds.push(...batch.map((point) => point.pointId));
            continue;
          }
          if (posted.status === "insufficient_credits") {
            creditFailedPoints.push(
              ...allPoints
                .slice(offset)
                .map((point) => ({ id: point.pointId })),
            );
            break;
          }
          pending.push(...posted.tasks);
          postFailedPointIds.push(...posted.rejectedPointIds);
        }

        await pollLocalTasks(step, checkId, prepared.tracker, pending);

        if (creditFailedPoints.length > 0) {
          await pgStep(step, "record-credit-skip", undefined, () =>
            recordScheduledSkipReason(
              projectId,
              prepared.tracker.id,
              "insufficient_credits",
            ),
          );
        }
      } else {
        await runLiveSearches(step, prepared.plans, customer);
      }

      await pgStep(step, "complete", undefined, () => finalize());
    } catch (error) {
      console.error(
        `[local-seo] check ${checkId} failed: ${describeError(error)}`,
        error,
      );
      // A fresh DB-only step can finish partial work even if "complete"
      // exhausted its retries. Never replay a paid search for cleanup.
      await pgStep(step, "fail", undefined, () =>
        finalize(
          "The check could not finish. Saved points remain available. Submitted searches may still use credits.",
        ),
      );
    }
  }
}
