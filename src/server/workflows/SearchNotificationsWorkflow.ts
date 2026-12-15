import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import {
  processSearchBatch,
  SearchQuota,
} from "@/server/features/notifications/searchNotifications";
import { expireNotifications } from "@/server/features/notifications/NotificationRepository";
import { pgStep } from "./pgStep";
import { yieldingStep } from "./yieldingStep";

type Payload = { endDate: string; scheduledAt: number; resumeAfter?: string };
const RUN_BUDGET_MS = 12 * 60 * 60_000;
export class SearchNotificationsWorkflow extends WorkflowEntrypoint<
  Env,
  Payload
> {
  async run(event: WorkflowEvent<Payload>, engineStep: WorkflowStep) {
    const step = yieldingStep(engineStep);
    const { endDate, scheduledAt, resumeAfter } = event.payload;
    // Base the wait on the creation time so replays take the same path.
    if (event.timestamp.getTime() < scheduledAt)
      await step.sleepUntil("daily-start", scheduledAt);
    await pgStep(step, "expire", undefined, expireNotifications);
    const totals = { checked: 0, advanced: 0, events: 0, failed: 0, pauses: 0 };
    let after = resumeAfter;
    let lastClaimed = resumeAfter;
    let through: string | undefined;
    for (let i = 0; ; i++) {
      const result: Awaited<ReturnType<typeof processSearchBatch>> | null =
        await pgStep(
          step,
          `batch-${i}`,
          { retries: { limit: 2, delay: "30 seconds" }, timeout: "5 minutes" },
          async () => {
            // A sustained outage must not let runs pile up across dates.
            if (Date.now() - scheduledAt >= RUN_BUDGET_MS) return null;
            return processSearchBatch(endDate, after, scheduledAt, through);
          },
        );
      if (!result) {
        console.warn({
          event: "search_notifications_budget_exhausted",
          endDate,
          ...totals,
        });
        return lastClaimed;
      }
      totals.checked += result.checked;
      totals.advanced += result.advanced;
      totals.events += result.events;
      totals.failed += result.failed;
      lastClaimed = result.lastClaimed ?? lastClaimed;
      if (result.quota === SearchQuota.Daily) {
        console.warn({
          event: "search_notifications_daily_limit",
          endDate,
          ...totals,
        });
        return lastClaimed;
      }
      if (result.more) {
        after = lastClaimed;
      } else if (resumeAfter && !through) {
        // The tail is done. Check the earlier IDs once, up to the starting cursor.
        after = undefined;
        through = resumeAfter;
      } else {
        console.info({
          event: "search_notifications_complete",
          endDate,
          ...totals,
        });
        return;
      }
      if (result.quota === SearchQuota.Temporary) {
        totals.pauses++;
        console.warn({
          event: "search_notifications_throttled",
          endDate,
          ...totals,
        });
        await step.sleep(`quota-${i}`, "15 minutes");
      }
      if ((i + 1) % 100 === 0)
        console.info({
          event: "search_notifications_progress",
          endDate,
          ...totals,
        });
    }
  }
}
