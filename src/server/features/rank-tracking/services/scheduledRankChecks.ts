import { RankTrackingRepository } from "@/server/features/rank-tracking/repositories/RankTrackingRepository";
import { beginRankCheckRun } from "@/server/features/rank-tracking/services/rankCheckRunGuards";
import { customerHasPaidPlan } from "@/server/billing/subscription";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { FeatureFlag, isFeatureFlagOn } from "@/server/lib/featureFlags";
import {
  computeNextCheckAt,
  devicesCount,
  isScheduledRankTrackingInterval,
} from "@/shared/rank-tracking";
import { describeError } from "@/server/lib/errors";
import { STUCK_RUN_AFTER_MS } from "@/server/lib/startWorkflow";

// Work admitted per tick, in task units (keywords × devices). Admission
// control, not a hard rate limit: the first start of a tick is always
// admitted, so a config bigger than the budget (legal max:
// MAX_KEYWORDS_PER_CONFIG × 2 devices = 10,000 units) can never starve. Sized
// against DataForSEO's requests-per-minute account cap, where task_get polling
// is the binding term: one call per unit per poll round, rounds wake
// synchronized per tick, and a unit gets up to two reads, so polling from
// about six ticks overlaps the */5 cron — a full tick can burst ~500 polls
// into a single minute, stacking with the rounds of the ticks before it. A
// config admitted over the budget takes a tick of its own and polls at its own
// paced rate (TASK_GET_BATCH_MS in rankCheckPaths.ts), which
// MAX_TASK_UNITS_IN_FLIGHT bounds.
// 500/tick ≈ 144,000 units/day of small trackers — it binds during backlog
// catch-up and briefly during the 04:00–10:00 UTC default schedule window.
const SCHEDULED_TASK_UNIT_BUDGET = 500;

// A config bigger than the tick budget waits while this much work is in flight
// (every active check, manual ones included), so large trackers due together
// run a few at a time instead of all at once. One check polls at most 1,500
// task_gets a minute, so 30,000 units is at most three trackers of 5,000
// keywords on both devices and about 4,500 polls a minute, under half of
// DataForSEO's 10,000 requests a minute. That leaves the rest for manual
// checks, which nothing holds back, and for every other feature on the
// account. Overruns aren't loud failures: throttled polls delay collection and
// can leave tasks unfinished, which are read again and billed to the customer,
// so keep real headroom under the cap. A waiting config stays due and is tried
// again each tick; smaller configs behind it still start.
const MAX_TASK_UNITS_IN_FLIGHT = 30_000;

// Wall-clock guard for the per-config loop: sub-hourly crons are killed at 15
// minutes, and a skip-heavy tick pays serial Autumn round-trips per distinct
// org (worst case minutes, more when Autumn is degraded). Stopping early is
// safe — unprocessed configs stay due and the next tick resumes oldest-first.
const TICK_DEADLINE_MS = 3 * 60_000;

// Cap on the per-tick list of configs blocked by an active run. Blocked
// configs leave no durable trace on their row, so the summary names them.
const ALREADY_RUNNING_IDS_CAP = 20;

// Cron body for the `scheduled` Worker handler: start a rank-check run for every
// config that's due. Wrapped in `withPgClient` at the entrypoint (server.ts).
export async function runScheduledRankChecks(env: Env) {
  // Nothing is claimed while the pause flag is on, so every config stays due
  // and the scheduler works through the backlog, oldest first and within the
  // per-tick budget, once it's turned off. Runs already started keep going.
  const pauseFlag = FeatureFlag.PauseScheduledRankChecks;
  if (await isFeatureFlagOn(pauseFlag)) {
    console.warn({ event: "rank_tracking_scheduler_paused", flag: pauseFlag });
    return;
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const dueConfigs =
    await RankTrackingRepository.getDueConfigsWithOrganization(nowIso);
  const isHosted = await isHostedServerAuthMode();
  const keywordCounts = await RankTrackingRepository.getKeywordCountsForConfigs(
    dueConfigs.map((config) => config.id),
  );
  let unitsInFlight = await RankTrackingRepository.getTaskUnitsInFlight(
    new Date(now.getTime() - STUCK_RUN_AFTER_MS),
  );

  // Function-local so it lives exactly one tick: at module scope this would be
  // cross-invocation global state in Workers, and a rejection would be cached
  // forever. Within a tick, a rejection staying memoized is intentional — one
  // Autumn call per org, and that org's configs simply stay due.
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
  let unitsStarted = 0;
  let started = 0;
  let stoppedByBudget = false;
  let stoppedByDeadline = false;
  let waitingForCapacity = 0;
  let skippedFree = 0;
  let skippedNoKeywords = 0;
  let concurrentChangeSkips = 0;
  let alreadyRunning = 0;
  const alreadyRunningConfigIds: string[] = [];
  let planCheckErrors = 0;
  let workflowStartErrors = 0;
  let configErrors = 0;

  for (const config of dueConfigs) {
    if (Date.now() >= deadline) {
      stoppedByDeadline = true;
      break;
    }
    // Per-config containment: one bad row (e.g. malformed next_check_at, which
    // sorts first and would head every scan) or transient DB error must not
    // starve the rest of the tick or suppress the summary log.
    try {
      const interval = isScheduledRankTrackingInterval(config.scheduleInterval)
        ? config.scheduleInterval
        : null;
      // Unreachable: the due query excludes manual configs and NULL next check
      // times. Narrow rather than assert so a query change can't produce a run
      // with no schedule anchor.
      if (!interval || !config.nextCheckAt) continue;

      const kwCount = keywordCounts.get(config.id) ?? 0;
      const taskUnits = kwCount * devicesCount(config.devices);
      // Projected stop: admit only what fits the budget. The first start of a
      // tick is exempt so an oversized config can never starve, and zero-unit
      // rows (no keywords) always advance.
      if (
        started > 0 &&
        unitsStarted + taskUnits > SCHEDULED_TASK_UNIT_BUDGET
      ) {
        stoppedByBudget = true;
        break;
      }

      if (
        taskUnits > SCHEDULED_TASK_UNIT_BUDGET &&
        unitsInFlight + taskUnits > MAX_TASK_UNITS_IN_FLIGHT
      ) {
        waitingForCapacity++;
        continue;
      }

      const observedNextCheckAt = config.nextCheckAt;
      const nextCheckAt = computeNextCheckAt(interval, observedNextCheckAt);

      if (kwCount === 0) {
        const claimed = await RankTrackingRepository.claimDueConfig({
          configId: config.id,
          projectId: config.projectId,
          observedNextCheckAt,
          observedMarketVersion: config.marketVersion,
          nextCheckAt,
          lastSkipReason: "no_keywords",
        });
        if (claimed) skippedNoKeywords++;
        else concurrentChangeSkips++;
        continue;
      }

      // Self-hosted deployments treat every config as paid and make no Autumn
      // calls at all.
      let hasPaidPlan = true;
      if (isHosted) {
        try {
          hasPaidPlan = await checkPaidPlan(config.organizationId);
        } catch (err) {
          // Never write nextCheckAt on an error: it is the schedule anchor, so
          // an error write would permanently shift this config's slot and
          // herd-sync configs after an outage. Leaving the row due is the retry.
          console.error(
            `[cron] Plan check failed for config ${config.id} (${config.domain}):`,
            err,
          );
          planCheckErrors++;
          continue;
        }
      }

      if (!hasPaidPlan) {
        const claimed = await RankTrackingRepository.claimDueConfig({
          configId: config.id,
          projectId: config.projectId,
          observedNextCheckAt,
          observedMarketVersion: config.marketVersion,
          nextCheckAt,
          lastSkipReason: "plan_required",
        });
        if (claimed) skippedFree++;
        else concurrentChangeSkips++;
        continue;
      }

      // Claim the slot before starting. Clearing lastSkipReason here is what
      // lets an upgraded org drop the "plan_required" badge — the workflow only
      // writes null on a fully successful run.
      const claimed = await RankTrackingRepository.claimDueConfig({
        configId: config.id,
        projectId: config.projectId,
        observedNextCheckAt,
        observedMarketVersion: config.marketVersion,
        nextCheckAt,
        lastSkipReason: null,
      });
      if (!claimed) {
        concurrentChangeSkips++;
        continue;
      }

      let result;
      try {
        result = await beginRankCheckRun({
          workflow: env.RANK_CHECK_WORKFLOW,
          config,
          projectId: config.projectId,
          billingCustomer: {
            userId: "system",
            userEmail: "system@openseo.so",
            organizationId: config.organizationId,
            projectId: config.projectId,
          },
          keywordsTotal: kwCount,
          trigger: "scheduled",
          workflowStartErrorMessage: "Failed to start scheduled workflow",
        });
      } catch (err) {
        // Leave the schedule advanced: a systemic Workflows outage must not
        // make hundreds of configs due again on the next tick.
        workflowStartErrors++;
        console.error(
          `[cron] Failed to start scheduled rank check for config ${config.id} (${config.domain}): ${describeError(err)}`,
          err,
        );
        continue;
      }

      if (result.ok) {
        unitsStarted += taskUnits;
        unitsInFlight += taskUnits;
        started++;
        continue;
      }

      if (result.reason === "market_changed") {
        concurrentChangeSkips++;
      } else {
        alreadyRunning++;
        if (alreadyRunningConfigIds.length < ALREADY_RUNNING_IDS_CAP) {
          alreadyRunningConfigIds.push(config.id);
        }
      }
      // Nothing was started, so give the slot back and retry next tick once the
      // blocking run clears. A manual edit landing in between wins the CAS.
      const restored = await RankTrackingRepository.claimDueConfig({
        configId: config.id,
        projectId: config.projectId,
        observedNextCheckAt: nextCheckAt,
        nextCheckAt: observedNextCheckAt,
      });
      if (!restored) {
        console.log(
          `[cron] Could not restore schedule for config ${config.id} (${config.domain}) — changed concurrently`,
        );
      }
    } catch (err) {
      configErrors++;
      console.error(
        `[cron] Error processing config ${config.id} (${config.domain}):`,
        err,
      );
    }
  }

  // Oldest by the due query's next_check_at ASC ordering.
  const oldestDue = dueConfigs[0]?.nextCheckAt;
  // Object argument (not an interpolated string) so Workers Logs indexes the
  // fields. Error level when anything failed, so ticks that need attention
  // surface in error-filtered views.
  const logSummary =
    planCheckErrors + workflowStartErrors + configErrors > 0
      ? console.error
      : console.log;
  logSummary({
    event: "rank_tracking_scheduler_summary",
    candidates: dueConfigs.length,
    started,
    unitsStarted,
    budget: SCHEDULED_TASK_UNIT_BUDGET,
    stoppedByBudget,
    stoppedByDeadline,
    waitingForCapacity,
    unitsInFlight,
    skippedFree,
    skippedNoKeywords,
    concurrentChangeSkips,
    alreadyRunning,
    alreadyRunningConfigIds,
    planCheckErrors,
    workflowStartErrors,
    configErrors,
    oldestDueAgeMs: oldestDue
      ? Date.now() - new Date(oldestDue).getTime()
      : null,
  });
}
