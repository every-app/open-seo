import { env } from "cloudflare:workers";
import {
  LocalSeoRepository as repo,
  type LocalTrackerRow,
} from "../repositories/LocalSeoRepository";
import {
  claimDueTracker,
  getKeywordCountsForTrackers,
  listDueTrackersWithOrganization,
} from "../repositories/localScheduleQueries";
import { getRunningLocalCheck } from "./LocalSeoService";
import {
  buildLocalCheckPayload,
  finalizeLocalCheck,
} from "./localSeoCollection";
import {
  customerHasPaidPlan,
  getOrCreateOrganizationCustomer,
  getUsageCreditsRemaining,
  type BillingCustomerContext,
} from "@/server/billing/subscription";
import { sendCreditsExhaustedEvent } from "@/server/email/onboarding-drip";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { FeatureFlag, isFeatureFlagOn } from "@/server/lib/featureFlags";
import {
  computeNextCheckAt,
  isScheduledRankTrackingInterval,
  MAX_TASKS_PER_POST,
} from "@/shared/rank-tracking";
import {
  estimateLocalScheduledCheckCost,
  LocalCheckTrigger,
} from "@/shared/local-seo";
import { describeError } from "@/server/lib/errors";
import {
  startWorkflow,
  terminateStuckWorkflow,
} from "@/server/lib/startWorkflow";

// Searches admitted per cron tick (keywords × grid points). First tracker of a
// tick is always admitted so a maxed-out 5×5 × 20-keyword tracker (500 searches)
// never starves. Trackers past the budget stay due for the next 5-minute tick,
// oldest first.
const SCHEDULED_LOCAL_SEARCH_BUDGET = 500;

// Wall-clock guard for the per-tracker loop (same rationale as
// scheduledRankChecks.ts). Unprocessed trackers stay due for the next tick.
const TICK_DEADLINE_MS = 3 * 60_000;

const ALREADY_RUNNING_IDS_CAP = 20;

/**
 * Matches `reserveUsageCredits`'s pool placement: each 100-task POST batch must
 * fit inside either monthly or top-up credits on its own, never split across
 * both. Checking this up front avoids starting a workflow whose batch will be
 * refused even though `monthly + topup >= total`.
 */
function fitsCreditBalances(
  searches: number,
  monthlyRemaining: number,
  topupRemaining: number,
): boolean {
  let monthly = Math.max(monthlyRemaining, 0);
  let topup = Math.max(topupRemaining, 0);
  for (let left = searches; left > 0; left -= MAX_TASKS_PER_POST) {
    const need = estimateLocalScheduledCheckCost(
      Math.min(left, MAX_TASKS_PER_POST),
    ).costCredits;
    if (monthly >= need) monthly -= need;
    else if (topup >= need) topup -= need;
    else return false;
  }
  return true;
}

type ScheduledLocalStartResult =
  | { ok: true; checkId: string }
  | { ok: false; reason: "no_keywords" | "already_running" };

/** Starts one standard-queue scheduled check after the cron claims its slot. */
async function startScheduledCheck(
  tracker: LocalTrackerRow,
  customer: BillingCustomerContext,
): Promise<ScheduledLocalStartResult> {
  const keywords = await repo.getKeywords(tracker.id);
  if (!keywords.length) return { ok: false, reason: "no_keywords" };
  if (await getRunningLocalCheck(tracker.projectId, tracker.id))
    return { ok: false, reason: "already_running" };

  const { check, scans, points } = buildLocalCheckPayload(
    tracker.projectId,
    tracker,
    keywords,
    crypto.randomUUID(),
    LocalCheckTrigger.Scheduled,
  );
  try {
    await repo.createCheck(check, scans, points);
  } catch (error) {
    const blocker = await repo.getActiveCheck(tracker.projectId, tracker.id);
    if (blocker) return { ok: false, reason: "already_running" };
    throw error;
  }
  try {
    await startWorkflow(
      env.LOCAL_RANK_WORKFLOW,
      { id: check.id, params: { checkId: check.id, customer } },
      "scheduled local rank check",
    );
  } catch (error) {
    await finalizeLocalCheck(
      tracker.projectId,
      check.id,
      "Failed to start scheduled workflow.",
    );
    await terminateStuckWorkflow(env.LOCAL_RANK_WORKFLOW, check.id);
    throw error;
  }
  return { ok: true, checkId: check.id };
}

/** Cron body: start a standard-queue check for every due Local SEO tracker. */
export async function runScheduledLocalChecks() {
  const pauseFlag = FeatureFlag.PauseScheduledLocalChecks;
  if (await isFeatureFlagOn(pauseFlag)) {
    console.warn({ event: "local_seo_scheduler_paused", flag: pauseFlag });
    return;
  }

  const nowIso = new Date().toISOString();
  const dueTrackers = await listDueTrackersWithOrganization(nowIso);
  const isHosted = await isHostedServerAuthMode();
  const keywordCounts = await getKeywordCountsForTrackers(
    dueTrackers.map(({ tracker }) => tracker.id),
  );

  // Per-tick memoization so one org with many businesses pays one Autumn check.
  const paidPlanChecks = new Map<string, Promise<boolean>>();
  const checkPaidPlan = (organizationId: string) => {
    let check = paidPlanChecks.get(organizationId);
    if (!check) {
      check = customerHasPaidPlan(organizationId, { retryDenied: true });
      paidPlanChecks.set(organizationId, check);
    }
    return check;
  };

  const deadline = Date.now() + TICK_DEADLINE_MS;
  let searchesStarted = 0;
  let started = 0;
  let stoppedByBudget = false;
  let stoppedByDeadline = false;
  let skippedFree = 0;
  let skippedNoKeywords = 0;
  let skippedNoCredits = 0;
  let concurrentChangeSkips = 0;
  let alreadyRunning = 0;
  const alreadyRunningTrackerIds: string[] = [];
  let planCheckErrors = 0;
  let creditCheckErrors = 0;
  let workflowStartErrors = 0;
  let trackerErrors = 0;

  for (const { tracker, organizationId } of dueTrackers) {
    if (Date.now() >= deadline) {
      stoppedByDeadline = true;
      break;
    }
    try {
      const interval = isScheduledRankTrackingInterval(tracker.scheduleInterval)
        ? tracker.scheduleInterval
        : null;
      if (!interval || !tracker.nextCheckAt) continue;

      const kwCount = keywordCounts.get(tracker.id) ?? 0;
      const searches = kwCount * tracker.gridSize ** 2;
      if (
        started > 0 &&
        searchesStarted + searches > SCHEDULED_LOCAL_SEARCH_BUDGET
      ) {
        stoppedByBudget = true;
        break;
      }

      const observedNextCheckAt = tracker.nextCheckAt;
      const nextCheckAt = computeNextCheckAt(interval, observedNextCheckAt);

      if (kwCount === 0) {
        const claimed = await claimDueTracker({
          trackerId: tracker.id,
          projectId: tracker.projectId,
          observedNextCheckAt,
          nextCheckAt,
          lastSkipReason: "no_keywords",
        });
        if (claimed) skippedNoKeywords++;
        else concurrentChangeSkips++;
        continue;
      }

      let hasPaidPlan = true;
      if (isHosted) {
        try {
          hasPaidPlan = await checkPaidPlan(organizationId);
        } catch (err) {
          // Leave nextCheckAt untouched on an Autumn error so the slot doesn't
          // drift and the next tick retries cleanly.
          console.error(
            `[cron] Plan check failed for local tracker ${tracker.id} (${tracker.title}):`,
            err,
          );
          planCheckErrors++;
          continue;
        }
      }

      if (!hasPaidPlan) {
        const claimed = await claimDueTracker({
          trackerId: tracker.id,
          projectId: tracker.projectId,
          observedNextCheckAt,
          nextCheckAt,
          lastSkipReason: "plan_required",
        });
        if (claimed) skippedFree++;
        else concurrentChangeSkips++;
        continue;
      }

      const customer: BillingCustomerContext = {
        organizationId,
        userId: "system",
        userEmail: "system@openseo.so",
        projectId: tracker.projectId,
      };

      // Check credits before claiming the slot so a transient Autumn error
      // leaves nextCheckAt untouched and retries on the next tick.
      let credits = null;
      if (isHosted) {
        try {
          const { id } = await getOrCreateOrganizationCustomer(customer);
          credits = await getUsageCreditsRemaining(id);
        } catch (err) {
          console.error(
            `[cron] Credit check failed for local tracker ${tracker.id} (${tracker.title}):`,
            err,
          );
          creditCheckErrors++;
          continue;
        }
      }
      if (
        credits &&
        !fitsCreditBalances(
          searches,
          credits.monthlyRemaining,
          credits.topupRemaining,
        )
      ) {
        const claimed = await claimDueTracker({
          trackerId: tracker.id,
          projectId: tracker.projectId,
          observedNextCheckAt,
          nextCheckAt,
          lastSkipReason: "insufficient_credits",
        });
        if (!claimed) {
          concurrentChangeSkips++;
          continue;
        }
        skippedNoCredits++;
        if (!credits.topupBudgetReached) {
          await sendCreditsExhaustedEvent(customer);
        }
        continue;
      }

      if (await getRunningLocalCheck(tracker.projectId, tracker.id)) {
        alreadyRunning++;
        if (alreadyRunningTrackerIds.length < ALREADY_RUNNING_IDS_CAP) {
          alreadyRunningTrackerIds.push(tracker.id);
        }
        continue;
      }

      // Claim the slot before starting. Clearing lastSkipReason here lets an
      // upgraded or topped-up org drop an earlier skip badge.
      const claimed = await claimDueTracker({
        trackerId: tracker.id,
        projectId: tracker.projectId,
        observedNextCheckAt,
        nextCheckAt,
        lastSkipReason: null,
      });
      if (!claimed) {
        concurrentChangeSkips++;
        continue;
      }

      let result;
      try {
        result = await startScheduledCheck(tracker, customer);
      } catch (err) {
        // Leave the schedule advanced: a systemic Workflows outage must not
        // make hundreds of trackers due again on the next tick (matches
        // scheduledRankChecks.ts).
        workflowStartErrors++;
        console.error(
          `[cron] Failed to start scheduled local check for tracker ${tracker.id} (${tracker.title}): ${describeError(err)}`,
          err,
        );
        continue;
      }

      if (result.ok) {
        searchesStarted += searches;
        started++;
        continue;
      }

      if (result.reason === "already_running") {
        alreadyRunning++;
        if (alreadyRunningTrackerIds.length < ALREADY_RUNNING_IDS_CAP) {
          alreadyRunningTrackerIds.push(tracker.id);
        }
        // Nothing started; give the slot back so the next tick retries once the
        // blocking check finishes. A concurrent schedule edit wins the CAS.
        await claimDueTracker({
          trackerId: tracker.id,
          projectId: tracker.projectId,
          observedNextCheckAt: nextCheckAt,
          nextCheckAt: observedNextCheckAt,
        });
        continue;
      }

      // Keywords were removed between the initial count and check creation.
      await claimDueTracker({
        trackerId: tracker.id,
        projectId: tracker.projectId,
        observedNextCheckAt: nextCheckAt,
        nextCheckAt,
        lastSkipReason: result.reason,
      });
      skippedNoKeywords++;
    } catch (err) {
      trackerErrors++;
      console.error(
        `[cron] Error processing local tracker ${tracker.id} (${tracker.title}):`,
        err,
      );
    }
  }

  const oldestDue = dueTrackers[0]?.tracker.nextCheckAt;
  const logSummary =
    planCheckErrors + creditCheckErrors + workflowStartErrors + trackerErrors >
    0
      ? console.error
      : console.log;
  logSummary({
    event: "local_seo_scheduler_summary",
    candidates: dueTrackers.length,
    started,
    searchesStarted,
    budget: SCHEDULED_LOCAL_SEARCH_BUDGET,
    stoppedByBudget,
    stoppedByDeadline,
    skippedFree,
    skippedNoKeywords,
    skippedNoCredits,
    concurrentChangeSkips,
    alreadyRunning,
    alreadyRunningTrackerIds,
    planCheckErrors,
    creditCheckErrors,
    workflowStartErrors,
    trackerErrors,
    oldestDueAgeMs: oldestDue
      ? Date.now() - new Date(oldestDue).getTime()
      : null,
  });
}
