import { shiftDate } from "@/server/features/analytics/analyticsDates";
import { mapApiKeyProviderError } from "@/server/features/analytics/apiKeyProviderErrors";
import {
  numberOrNull,
  type ReportRow,
} from "@/server/features/analytics/keyProviderReports";
import type { PosthogQueryRow } from "@/server/lib/posthogClient";
import { AnalyticsProvider } from "@/shared/analytics";

// What every PostHog report shares: date bounds in the project's time zone,
// session metrics, row normalization and error mapping.

export const ORGANIC_DEFINITION =
  "PostHog's Organic Search channel: sessions whose $channel_type is 'Organic Search' (a search-engine referrer with no paid click ID or paid UTM medium). It is PostHog's own grouping, so counts won't match Google Analytics exactly.";

export const SESSION_METRICS = [
  "sessions",
  "visitors",
  "pageviews",
  "bounceRate",
  "avgSessionDuration",
] as const;
export const SESSION_METRIC_SQL = `count() AS sessions, uniq(distinct_id) AS visitors, sum($pageview_count) AS pageviews, avg($is_bounce) AS bounceRate, avg($session_duration) AS avgSessionDuration`;

/** `column` falls inside the inclusive day range, in the project's time zone. */
export function inRange(
  column: string,
  range: { startDate: string; endDate: string },
  timeZone: string,
): string {
  const end = shiftDate(range.endDate, 1);
  return `${column} >= toDateTime('${range.startDate} 00:00:00', '${timeZone}') AND ${column} < toDateTime('${end} 00:00:00', '${timeZone}')`;
}

export function normalizeRow(
  row: PosthogQueryRow,
  dimensions: readonly string[],
  metrics: readonly string[],
): ReportRow {
  return Object.fromEntries<string | number | null>([
    ...dimensions.map((name): [string, string | null] => {
      const value = row[name];
      return [
        name,
        typeof value === "string" || typeof value === "number"
          ? String(value)
          : null,
      ];
    }),
    ...metrics.map((name): [string, number | null] => [
      name,
      numberOrNull(row[name]),
    ]),
  ]);
}

export function mapPosthogError(error: unknown): never {
  mapApiKeyProviderError(
    error,
    AnalyticsProvider.PostHog,
    "Connect PostHog again with a key that has query:read and project:read access.",
  );
}
