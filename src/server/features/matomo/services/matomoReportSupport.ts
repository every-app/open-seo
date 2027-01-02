import { z } from "zod";
import { mapApiKeyProviderError } from "@/server/features/analytics/apiKeyProviderErrors";
import {
  MAX_ROWS,
  numberOrNull,
  type ReportRow,
} from "@/server/features/analytics/keyProviderReports";
import type { AnalyticsKeyConnection } from "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository";
import {
  AnalyticsErrorCode,
  AnalyticsReportError,
} from "@/server/lib/analyticsErrors";
import type { MatomoClient, MatomoRow } from "@/server/lib/matomoClient";
import { AnalyticsProvider } from "@/shared/analytics";

// What every Matomo report shares: how it decides what counts as organic
// search, its metric rows and error mapping.

export const SEARCH_SEGMENT = "referrerType==search";
const SEARCH_REFERRER_TYPE = 2;
// One row past the cap, so a report that reaches it says so (row_cap_reached).
export const ROW_LIMIT = MAX_ROWS + 1;
export const MAX_GOALS = 50;

export const ORGANIC_DEFINITION =
  "Matomo's Search Engines channel: visits whose referrer Matomo recognizes as a search engine. Campaign-tagged visits count as Campaigns, not search. It is Matomo's own grouping, so counts won't match Google Analytics exactly.";
export const SEGMENT_DEFINITION = `These are visits in Matomo's ${SEARCH_SEGMENT} segment, its Search Engines channel.`;
const SEGMENT_MISSING_NOTE = `Matomo returned nothing for the ${SEARCH_SEGMENT} segment. If this site has organic visits, Matomo isn't archiving that segment: add a segment with that definition in Matomo, set it to be processed in the background for all websites, and archive past dates with core:invalidate-report-data.`;
export const VISIT_METRICS = [
  "visits",
  "actions",
  "bounceRate",
  "avgVisitDuration",
  "visitsConverted",
] as const;

export function mapMatomoError(error: unknown): never {
  mapApiKeyProviderError(
    error,
    AnalyticsProvider.Matomo,
    "Connect Matomo again with a token from a user who can view this site.",
  );
}

export function unsupported(message: string): never {
  throw new AnalyticsReportError(AnalyticsErrorCode.OptionUnsupported, message);
}

export function ratio(part: number | null, whole: number | null) {
  return part === null || !whole ? null : part / whole;
}

/** A channel row's visit metrics, with bounce rate and average visit seconds. */
export function visitMetrics(row: MatomoRow | undefined): ReportRow {
  const visits = numberOrNull(row?.nb_visits) ?? 0;
  return {
    visits,
    actions: numberOrNull(row?.nb_actions) ?? 0,
    bounceRate: ratio(numberOrNull(row?.bounce_count), visits),
    avgVisitDuration: ratio(numberOrNull(row?.sum_visit_length), visits),
    visitsConverted: numberOrNull(row?.nb_visits_converted) ?? 0,
  };
}

export function isSearchRow(row: MatomoRow) {
  return (
    row.segment === SEARCH_SEGMENT ||
    row.referrer_type === SEARCH_REFERRER_TYPE ||
    row.label === "Search Engines"
  );
}

export function label(row: MatomoRow): string {
  return typeof row.label === "string" || typeof row.label === "number"
    ? String(row.label)
    : "";
}

export function rangeParams(
  connection: AnalyticsKeyConnection,
  range: { startDate: string; endDate: string },
) {
  return {
    idSite: connection.siteId,
    period: "range",
    date: `${range.startDate},${range.endDate}`,
  };
}

export function safeUrl(value: unknown): URL | null {
  if (typeof value !== "string") return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

const goalSchema = z.object({
  idgoal: z.union([z.string(), z.number()]).transform(String),
  name: z.string(),
});
const goalListSchema = z.union([
  z.array(z.unknown()),
  z.record(z.string(), z.unknown()).transform(Object.values),
]);

/** A site's goals; Matomo lists them as an array or keyed by id. */
export async function readGoals(
  client: MatomoClient,
  connection: AnalyticsKeyConnection,
) {
  const value = await client.raw("Goals.getGoals", {
    idSite: connection.siteId,
  });
  const list = goalListSchema.safeParse(value);
  if (!list.success) return [];
  return list.data.flatMap((goal) => {
    const parsed = goalSchema.safeParse(goal);
    return parsed.success
      ? [{ id: parsed.data.idgoal, name: parsed.data.name }]
      : [];
  });
}

const segmentSchema = z.object({
  definition: z.string(),
  auto_archive: z.union([z.string(), z.number()]).transform(String),
});

/**
 * Why a segmented report came back empty: Matomo serves a segment only once
 * it archives it. Asked only for an empty report.
 */
export async function emptySegmentNote(
  client: MatomoClient,
  connection: AnalyticsKeyConnection,
): Promise<{ warnings?: string[]; note?: string }> {
  const value = await client.raw("SegmentEditor.getAll", {
    idSite: connection.siteId,
  });
  const segments = z.array(z.unknown()).safeParse(value);
  const archived = (segments.success ? segments.data : []).some((segment) => {
    const parsed = segmentSchema.safeParse(segment);
    return (
      parsed.success &&
      decodeURIComponent(parsed.data.definition) === SEARCH_SEGMENT &&
      parsed.data.auto_archive === "1"
    );
  });
  return archived
    ? {}
    : { warnings: ["search_segment_not_archived"], note: SEGMENT_MISSING_NOTE };
}
