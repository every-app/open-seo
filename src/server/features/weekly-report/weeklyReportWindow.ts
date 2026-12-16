import { resolveDateRange } from "@/server/features/gsc/searchAnalytics";
import { previousPeriod } from "@/server/features/gsc/searchPerformanceReport";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// Monday 15:00 UTC is 7am Pacific in winter, 8am in summer. Sends run on the
// 5-minute cron from then for a day, so a large week drains over several
// ticks and a failed tick is retried by the next one.
const SEND_START_HOUR_UTC = 15;
const SEND_WINDOW_MS = DAY_MS;

export type WeeklyReportWeek = {
  /** Monday (UTC) of the send, YYYY-MM-DD: the idempotency key's week. */
  weekStart: string;
  /** The last seven days of Search Console data, and the seven before. Both
   *  inclusive, YYYY-MM-DD, the same as the app's "Last 7 days". */
  range: { startDate: string; endDate: string };
  previousRange: { startDate: string; endDate: string };
};

/** The week to send, or null outside the Monday send window. The data range
 *  hangs off the Monday, not the moment of sending, so every report of one
 *  week covers the same dates. It ends three days before the Monday, as the
 *  app's ranges do, because Search Console trails by two to three days and a
 *  fresher end would read as a drop. */
export function getWeeklyReportWeek(now: Date): WeeklyReportWeek | null {
  const daysSinceMonday = (now.getUTCDay() + 6) % 7;
  const monday = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() - daysSinceMonday,
    ),
  );
  const sendStart = monday.getTime() + SEND_START_HOUR_UTC * HOUR_MS;
  const elapsed = now.getTime() - sendStart;
  if (elapsed < 0 || elapsed >= SEND_WINDOW_MS) return null;

  // Midnight UTC is still Sunday in Pacific time. The send window opens
  // on Monday in both zones, even for reports retried on Tuesday.
  const range = resolveDateRange(
    { dateRange: "last_7_days" },
    new Date(sendStart),
  );
  return {
    weekStart: monday.toISOString().slice(0, 10),
    range,
    previousRange: previousPeriod(range.startDate, range.endDate),
  };
}
