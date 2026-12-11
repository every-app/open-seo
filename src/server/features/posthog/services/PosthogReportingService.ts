import {
  comparisonValue,
  previousPeriod,
  resolveReportDateRange,
} from "@/server/features/analytics/analyticsDates";
import { PosthogService } from "@/server/features/posthog/services/PosthogService";
import {
  inRange,
  mapPosthogError,
  MAX_ROWS,
  MAX_TREND_ROWS,
  normalizePage,
  normalizeRow,
  numberOrNull,
  ORGANIC_DEFINITION,
  requireConnection,
  SESSION_METRIC_SQL,
  SESSION_METRICS,
  source,
  type DateInput,
  type PageInput,
} from "@/server/features/posthog/services/posthogReportSupport";

// Fixed HogQL reports over PostHog's `sessions` and `events` tables. Every
// value spliced into a query is a validated date or time zone; nothing a
// caller types reaches HogQL.

type PosthogChannel = "organic_search" | "all";
type PosthogAcquisitionBreakdown =
  | "channel_group"
  | "source_medium"
  | "campaign";
type PosthogConversionBreakdown = "event" | "event_and_landing_page";

const CONVERSIONS_DEFINITION =
  "PostHog has no conversion flag, so these are the project's custom events (names not starting with $) sent from a browser session. Decide which of them are conversions.";

/**
 * One grouped report: the page of rows plus the number of groups, from a
 * single sorted query and a count of its groups.
 */
async function runGroupedReport(input: {
  projectId: string;
  reportKind: string;
  page: PageInput;
  channel: PosthogChannel;
  breakdown: string | null;
  dimensions: readonly { name: string; sql: string }[];
  metrics: readonly string[];
  metricSql: string;
  from: string;
  where: (range: { startDate: string; endDate: string }, tz: string) => string;
  orderMetric: string;
  definition: string | null;
}) {
  const connection = await requireConnection(input.projectId);
  const dateRange = resolveReportDateRange(input.page, connection.timeZone);
  const { limit, offset } = normalizePage(input.page);
  const where = input.where(dateRange.resolvedDateRange, connection.timeZone);
  const selectDimensions = input.dimensions
    .map((dimension) => `${dimension.sql} AS ${dimension.name}`)
    .join(", ");
  const groupBy = input.dimensions
    .map((dimension) => dimension.name)
    .join(", ");
  try {
    const client = await PosthogService.clientFor(connection);
    const [rows, totals] = await Promise.all([
      client.query(
        connection.siteId,
        `SELECT ${selectDimensions}, ${input.metricSql} FROM ${input.from} WHERE ${where} GROUP BY ${groupBy} ORDER BY ${input.orderMetric} DESC, ${groupBy} LIMIT ${offset + limit}`,
      ),
      client.query(
        connection.siteId,
        // Counts no further than the row cap: past it the report only says so.
        `SELECT count() AS total FROM (SELECT ${selectDimensions} FROM ${input.from} WHERE ${where} GROUP BY ${groupBy} LIMIT ${MAX_ROWS + 1})`,
      ),
    ]);
    const dimensionNames = input.dimensions.map((dimension) => dimension.name);
    const pageRows = rows
      .slice(offset)
      .map((row) => normalizeRow(row, dimensionNames, input.metrics));
    const groupCount = numberOrNull(totals[0]?.total) ?? pageRows.length;
    const totalRowCount = Math.min(groupCount, MAX_ROWS);
    // Paging stops at MAX_ROWS; the warning says rows exist past it.
    const hasMore =
      pageRows.length > 0 && offset + pageRows.length < totalRowCount;
    return {
      status: "ok" as const,
      source: source(connection),
      request: {
        reportKind: input.reportKind,
        requestedDateRange: dateRange.requestedDateRange,
        resolvedDateRange: dateRange.resolvedDateRange,
        timeZone: connection.timeZone,
        channel: input.channel,
        breakdown: input.breakdown,
        dimensions: dimensionNames,
        metrics: [...input.metrics],
        limit,
        offset,
      },
      definition: input.definition,
      rowCount: pageRows.length,
      totalRowCount,
      rows: pageRows,
      pageInfo: {
        offset,
        limit,
        hasMore,
        nextOffset: hasMore ? offset + pageRows.length : null,
      },
      warnings: [
        ...dateRange.warnings,
        ...(groupCount > MAX_ROWS ? ["row_cap_reached"] : []),
      ],
    };
  } catch (error) {
    mapPosthogError(error);
  }
}

const organicSessions = `$channel_type = 'Organic Search'`;

async function getOrganicLandingPages(
  input: PageInput & { projectId: string },
) {
  return runGroupedReport({
    projectId: input.projectId,
    reportKind: "landing_pages",
    page: input,
    channel: "organic_search",
    breakdown: null,
    dimensions: [
      { name: "hostName", sql: "$entry_hostname" },
      { name: "landingPage", sql: "$entry_pathname" },
    ],
    metrics: SESSION_METRICS,
    metricSql: SESSION_METRIC_SQL,
    from: "sessions",
    where: (range, tz) =>
      `${inRange("$start_timestamp", range, tz)} AND ${organicSessions}`,
    orderMetric: "sessions",
    definition: ORGANIC_DEFINITION,
  });
}

const ACQUISITION_DIMENSIONS: Record<
  PosthogAcquisitionBreakdown,
  { name: string; sql: string }[]
> = {
  channel_group: [{ name: "channel", sql: "$channel_type" }],
  source_medium: [
    { name: "referringDomain", sql: "$entry_referring_domain" },
    { name: "utmSource", sql: "$entry_utm_source" },
    { name: "utmMedium", sql: "$entry_utm_medium" },
  ],
  campaign: [{ name: "utmCampaign", sql: "$entry_utm_campaign" }],
};

async function getTrafficAcquisition(
  input: PageInput & {
    projectId: string;
    breakdown?: PosthogAcquisitionBreakdown;
  },
) {
  const breakdown = input.breakdown ?? "channel_group";
  return runGroupedReport({
    projectId: input.projectId,
    reportKind: "traffic_acquisition",
    page: input,
    channel: "all",
    breakdown,
    dimensions: ACQUISITION_DIMENSIONS[breakdown],
    metrics: SESSION_METRICS,
    metricSql: SESSION_METRIC_SQL,
    from: "sessions",
    where: (range, tz) => inRange("$start_timestamp", range, tz),
    orderMetric: "sessions",
    definition: null,
  });
}

async function getConversions(
  input: PageInput & {
    projectId: string;
    breakdown?: PosthogConversionBreakdown;
    channel?: PosthogChannel;
  },
) {
  const breakdown = input.breakdown ?? "event";
  const channel = input.channel ?? "organic_search";
  return runGroupedReport({
    projectId: input.projectId,
    reportKind: "conversions",
    page: input,
    channel,
    breakdown,
    dimensions: [
      { name: "eventName", sql: "event" },
      ...(breakdown === "event_and_landing_page"
        ? [
            { name: "hostName", sql: "session.$entry_hostname" },
            { name: "landingPage", sql: "session.$entry_pathname" },
          ]
        : []),
    ],
    metrics: ["eventCount", "users"],
    metricSql: "count() AS eventCount, uniq(person_id) AS users",
    from: "events",
    where: (range, tz) =>
      [
        inRange("timestamp", range, tz),
        "NOT startsWith(event, '$')",
        "notEmpty($session_id)",
        ...(channel === "organic_search" ? [`session.${organicSessions}`] : []),
      ].join(" AND "),
    orderMetric: "eventCount",
    definition:
      channel === "organic_search"
        ? `${CONVERSIONS_DEFINITION} ${ORGANIC_DEFINITION}`
        : CONVERSIONS_DEFINITION,
  });
}

function totalsQuery(
  range: { startDate: string; endDate: string },
  timeZone: string,
) {
  return `SELECT ${SESSION_METRIC_SQL} FROM sessions WHERE ${inRange("$start_timestamp", range, timeZone)} AND ${organicSessions}`;
}

async function getOrganicOverview(
  input: DateInput & { projectId: string; trend?: "daily" | "weekly" },
) {
  const connection = await requireConnection(input.projectId);
  const tz = connection.timeZone;
  const dateRange = resolveReportDateRange(input, tz);
  const range = dateRange.resolvedDateRange;
  const previousDateRange = previousPeriod(range);
  const trend = input.trend ?? "daily";
  const bucket =
    trend === "weekly"
      ? `toStartOfWeek(toDate(toTimeZone($start_timestamp, '${tz}')), 1)`
      : `toDate(toTimeZone($start_timestamp, '${tz}'))`;
  const bucketName = trend === "weekly" ? "weekStart" : "date";
  try {
    const client = await PosthogService.clientFor(connection);
    const [currentRows, previousRows, trendRows] = await Promise.all([
      client.query(connection.siteId, totalsQuery(range, tz)),
      client.query(connection.siteId, totalsQuery(previousDateRange, tz)),
      client.query(
        connection.siteId,
        `SELECT ${bucket} AS ${bucketName}, ${SESSION_METRIC_SQL} FROM sessions WHERE ${inRange("$start_timestamp", range, tz)} AND ${organicSessions} GROUP BY ${bucketName} ORDER BY ${bucketName} LIMIT ${MAX_TREND_ROWS + 1}`,
      ),
    ]);
    const current = normalizeRow(currentRows[0] ?? {}, [], SESSION_METRICS);
    const previous = normalizeRow(previousRows[0] ?? {}, [], SESSION_METRICS);
    return {
      status: "ok" as const,
      source: source(connection),
      request: {
        requestedDateRange: dateRange.requestedDateRange,
        resolvedDateRange: range,
        previousDateRange,
        timeZone: tz,
        channel: "organic_search" as const,
        trend,
      },
      definition: ORGANIC_DEFINITION,
      current,
      previous,
      comparison: Object.fromEntries(
        SESSION_METRICS.map((metric) => [
          metric,
          comparisonValue(
            numberOrNull(current[metric]),
            numberOrNull(previous[metric]),
          ),
        ]),
      ),
      trend: trendRows
        .slice(0, MAX_TREND_ROWS)
        .map((row) => normalizeRow(row, [bucketName], SESSION_METRICS)),
      warnings: [
        ...dateRange.warnings,
        ...(trendRows.length > MAX_TREND_ROWS ? ["trend_truncated"] : []),
      ],
    };
  } catch (error) {
    mapPosthogError(error);
  }
}

export const PosthogReportingService = {
  getOrganicOverview,
  getOrganicLandingPages,
  getTrafficAcquisition,
  getConversions,
};
export type PosthogReportResult = Awaited<
  ReturnType<typeof PosthogReportingService.getOrganicLandingPages>
>;
export type PosthogOverviewResult = Awaited<
  ReturnType<typeof PosthogReportingService.getOrganicOverview>
>;
