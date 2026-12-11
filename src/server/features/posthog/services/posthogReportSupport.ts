import { shiftDate } from "@/server/features/analytics/analyticsDates";
import { mapApiKeyProviderError } from "@/server/features/analytics/apiKeyProviderErrors";
import {
  AnalyticsKeyConnectionRepository,
  type AnalyticsKeyConnection,
} from "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository";
import {
  AnalyticsErrorCode,
  AnalyticsReportError,
} from "@/server/lib/analyticsErrors";
import type { PosthogQueryRow } from "@/server/lib/posthogClient";
import { AnalyticsProvider } from "@/shared/analytics";

// What every PostHog report shares: the connection, its date bounds in the
// project's time zone, row normalization, paging limits and error mapping.

export const ORGANIC_DEFINITION =
  "PostHog's Organic Search channel: sessions whose $channel_type is 'Organic Search' (a search-engine referrer with no paid click ID or paid UTM medium). It is PostHog's own grouping, so counts won't match Google Analytics exactly.";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 1_000;
// Rows are paged in memory from one sorted query, so the deepest page reads
// at most this many rows.
export const MAX_ROWS = 10_000;
export const MAX_TREND_ROWS = 1_000;
const TIME_ZONE_PATTERN = /^[A-Za-z0-9_+\-/]+$/;

export const SESSION_METRICS = [
  "sessions",
  "visitors",
  "pageviews",
  "bounceRate",
  "avgSessionDuration",
] as const;
export const SESSION_METRIC_SQL = `count() AS sessions, uniq(distinct_id) AS visitors, sum($pageview_count) AS pageviews, avg($is_bounce) AS bounceRate, avg($session_duration) AS avgSessionDuration`;

export type DateInput = { startDate?: string; endDate?: string };
export type PageInput = DateInput & { limit?: number; offset?: number };
type Row = Record<string, string | number | null>;

export async function requireConnection(
  projectId: string,
): Promise<AnalyticsKeyConnection> {
  const connection = await AnalyticsKeyConnectionRepository.getByProjectId(
    projectId,
    AnalyticsProvider.PostHog,
  );
  if (!connection) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.NotConnected,
      "PostHog is not connected for this project.",
    );
  }
  if (!TIME_ZONE_PATTERN.test(connection.timeZone)) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.MalformedResponse,
      "PostHog reported a time zone OpenSEO can't use.",
    );
  }
  return connection;
}

/** `column` falls inside the inclusive day range, in the project's time zone. */
export function inRange(
  column: string,
  range: { startDate: string; endDate: string },
  timeZone: string,
): string {
  const end = shiftDate(range.endDate, 1);
  return `${column} >= toDateTime('${range.startDate} 00:00:00', '${timeZone}') AND ${column} < toDateTime('${end} 00:00:00', '${timeZone}')`;
}

export function numberOrNull(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function normalizeRow(
  row: PosthogQueryRow,
  dimensions: readonly string[],
  metrics: readonly string[],
): Row {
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

export function normalizePage(input: PageInput) {
  const limit = input.limit ?? DEFAULT_LIMIT;
  const offset = input.offset ?? 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.ValidationError,
      `limit must be an integer from 1 to ${MAX_LIMIT}.`,
    );
  }
  if (!Number.isInteger(offset) || offset < 0 || offset >= MAX_ROWS) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.ValidationError,
      `offset must be an integer from 0 to ${MAX_ROWS - 1}.`,
    );
  }
  // The last page before the cap is shorter than the limit asked for.
  return { limit: Math.min(limit, MAX_ROWS - offset), offset };
}

export function source(connection: AnalyticsKeyConnection) {
  return {
    provider: AnalyticsProvider.PostHog as const,
    host: connection.host,
    id: connection.siteId,
    name: connection.siteName,
  };
}
