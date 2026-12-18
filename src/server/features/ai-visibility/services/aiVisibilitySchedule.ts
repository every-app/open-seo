import { AppError } from "@/server/lib/errors";
import {
  AiVisibilityRepository as repo,
  type ConfigurationRows,
} from "../repositories/AiVisibilityRepository";
import { AiVisibilityError } from "./aiVisibilityErrors";
import { activeAiPrompts } from "./aiVisibilityConfiguration";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import type { AiRun } from "@/shared/ai-visibility";
import type { SetAiScheduleInput } from "@/types/schemas/ai-visibility";
import { computeNextCheckAt } from "@/shared/rank-tracking";
import { requireConfiguration } from "./aiVisibilityMutation";
import { getTracker } from "./aiVisibilityState";
import { startRun } from "./aiVisibilityRuns";
import { hasDataforseoAccess } from "@/server/lib/provider-access";

export type ReviewedAiSchedule = {
  config: ConfigurationRows;
  baselineCostUsd: number | null;
};

/**
 * Enables, reschedules or pauses tracking. The first enable also collects a
 * baseline now; an overdue next check is picked up by the scheduler.
 */
export async function setSchedule(
  input: SetAiScheduleInput,
  billing: BillingCustomerContext,
  reviewed?: ReviewedAiSchedule,
): Promise<{
  state: Awaited<ReturnType<typeof getTracker>>;
  run: AiRun | null;
}> {
  const config =
    reviewed?.config ?? (await requireConfiguration(input.projectId));
  if (config.tracker.projectId !== input.projectId)
    throw new AppError("CONFLICT");
  const { tracker } = config;
  if (!input.enabled) {
    await repo.updateTracker(tracker.id, { enabled: false });
    return { state: await getTracker(input), run: null };
  }
  const prompts = activeAiPrompts(config);
  if (!prompts.length)
    throw new AiVisibilityError(
      "NO_ACTIVE_PROMPTS",
      "Add active prompts before enabling scheduled tracking.",
    );
  if (!(await hasDataforseoAccess()))
    throw new AiVisibilityError(
      "PROVIDER_NOT_CONFIGURED",
      "Configure DataForSEO before enabling collection. Setup remains available.",
    );
  const scheduleInterval = input.scheduleInterval ?? tracker.scheduleInterval;
  // The stored next check is the chosen slot. An unchanged schedule keeps it.
  const nextCheckAt =
    input.scheduleTime ||
    scheduleInterval !== tracker.scheduleInterval ||
    !tracker.nextCheckAt
      ? computeNextCheckAt(scheduleInterval, null, input.scheduleTime)
      : tracker.nextCheckAt;
  const saveSchedule = async () => {
    const changes = {
      enabled: true,
      scheduleInterval,
      nextCheckAt,
      lastSkipReason: null,
    };
    if (!reviewed) {
      await repo.updateTracker(tracker.id, changes);
      return;
    }
    const updated = await repo.enableReviewedSchedule(
      tracker,
      prompts.map((p) => p.id),
      changes,
    );
    if (!updated)
      throw new AppError(
        "CONFLICT",
        "The AI tracker changed. Review its schedule again.",
      );
  };
  let run: AiRun | null = null;
  if (await repo.getLatestScheduledRun(input.projectId)) {
    await saveSchedule();
  } else {
    try {
      // Check the live price before enabling recurring charges. A credit
      // shortfall after approval still leaves the schedule in place.
      run = await startRun(config, "baseline", billing, {
        maxCostUsd: reviewed
          ? Math.min(
              reviewed.baselineCostUsd ?? 0,
              input.maxBaselineCostUsd ?? Infinity,
            )
          : (input.maxBaselineCostUsd ?? 0),
        onApproved: saveSchedule,
      });
    } catch (error) {
      // A check already running stands in for the baseline. Without credits
      // the schedule still saves, and the tracker says why no check ran.
      const runInProgress =
        error instanceof AiVisibilityError &&
        error.reason === "RUN_IN_PROGRESS";
      const noCredits =
        error instanceof AppError && error.code === "INSUFFICIENT_CREDITS";
      if (!runInProgress && !noCredits) throw error;
    }
  }
  return { state: await getTracker(input), run };
}
