import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import {
  processWeeklyReportBatch,
  WEEKLY_REPORT_BATCH_SIZE,
} from "@/server/features/weekly-report/sendWeeklyReports";
import type { WeeklyReportWeek } from "@/server/features/weekly-report/weeklyReportWindow";
import { pgStep } from "./pgStep";
import { yieldingStep } from "./yieldingStep";

type WeeklyReportWorkflowPayload = {
  week: WeeklyReportWeek;
  activeSinceIso: string;
};

// Each batch claims users in weekly_report_sends before sending and passes a
// 24h Loops Idempotency-Key, so retrying after a transient Postgres or network
// blip only processes unclaimed users.
const BATCH_STEP = {
  retries: { limit: 2, delay: "30 seconds" as const },
  timeout: "5 minutes" as const,
};

const PROGRESS_LOG_EVERY = 25;

export class WeeklyReportWorkflow extends WorkflowEntrypoint<
  Env,
  WeeklyReportWorkflowPayload
> {
  async run(
    event: WorkflowEvent<WeeklyReportWorkflowPayload>,
    engineStep: WorkflowStep,
  ) {
    const step = yieldingStep(engineStep);
    const { week, activeSinceIso } = event.payload;
    let afterUserId: string | undefined;
    let batches = 0;
    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (let batchIndex = 0; ; batchIndex++) {
      const result = await pgStep(step, `batch-${batchIndex}`, BATCH_STEP, () =>
        processWeeklyReportBatch({
          week,
          activeSinceIso,
          afterUserId,
          batchSize: WEEKLY_REPORT_BATCH_SIZE,
        }),
      );
      batches++;
      sent += result.sent;
      skipped += result.skipped;
      failed += result.failed;

      if (batches % PROGRESS_LOG_EVERY === 0) {
        console.log({
          event: "weekly_report_progress",
          weekStart: week.weekStart,
          batches,
          sent,
          skipped,
          failed,
        });
      }

      if (!result.nextCursor) break;
      afterUserId = result.nextCursor;
    }

    console.log({
      event: "weekly_report_complete",
      weekStart: week.weekStart,
      batches,
      sent,
      skipped,
      failed,
    });
  }
}
