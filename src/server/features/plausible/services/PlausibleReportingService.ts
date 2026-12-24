import {
  comparisonValue,
  previousPeriod,
  resolveReportDateRange,
} from "@/server/features/analytics/analyticsDates";
import {
  keyConnectionSource,
  MAX_TREND_ROWS,
  normalizePage,
  numberOrNull,
  pagedReport,
  requireKeyConnection,
  type DateInput,
  type PageInput,
  type ReportRow,
} from "@/server/features/analytics/keyProviderReports";
import type { AnalyticsKeyConnection } from "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository";
// oxlint-disable-next-line import/no-cycle -- existing cycle; untangle separately
import { PlausibleService } from "@/server/features/plausible/services/PlausibleService";
import {
  CONVERSIONS_DEFINITION,
  mapPlausibleError,
  metricName,
  ORGANIC_DEFINITION,
  ORGANIC_FILTER,
  reportRow,
  unsupported,
  VISIT_METRICS,
} from "@/server/features/plausible/services/plausibleReportSupport";
import { AnalyticsProvider } from "@/shared/analytics";

// Reports over Plausible's Stats API v2. Plausible pages and counts groups
// itself, so each report asks for one page; dates are read in the site's
// time zone on Plausible's side.

type PlausibleChannel = "organic_search" | "all";
type PlausibleAcquisitionBreakdown =
  | "channel_group"
  | "source_medium"
  | "campaign";
type PlausibleConversionBreakdown = "event" | "event_and_landing_page";
type Client = Awaited<ReturnType<typeof PlausibleService.clientFor>>;

// A site tracked on more hostnames than this is read on its busiest ones.
const MAX_HOSTNAMES = 10;

async function runReport(input: {
  projectId: string;
  page: PageInput;
  reportKind: string;
  channel: PlausibleChannel;
  breakdown: string | null;
  /** Plausible's dimension names, and what the report calls them. */
  dimensions: Record<string, string>;
  metrics: readonly string[];
  definition: string | null;
  read: (
    client: Client,
    connection: AnalyticsKeyConnection,
    query: {
      dateRange: { startDate: string; endDate: string };
      pagination: { limit: number; offset: number };
    },
  ) => Promise<{ rows: ReportRow[]; totalRows: number; warnings?: string[] }>;
}) {
  const connection = await requireKeyConnection(
    input.projectId,
    AnalyticsProvider.Plausible,
  );
  const dateRange = resolveReportDateRange(input.page, connection.timeZone);
  const page = normalizePage(input.page);
  try {
    const client = await PlausibleService.clientFor(connection);
    const { rows, totalRows, warnings } = await input.read(client, connection, {
      dateRange: dateRange.resolvedDateRange,
      pagination: page,
    });
    const report = pagedReport({
      connection,
      provider: AnalyticsProvider.Plausible,
      dateRange,
      page,
      reportKind: input.reportKind,
      channel: input.channel,
      breakdown: input.breakdown,
      dimensions: Object.values(input.dimensions),
      metrics: input.metrics.map(metricName),
      definition: input.definition,
      rows,
      totalRowCount: totalRows,
    });
    return { ...report, warnings: [...report.warnings, ...(warnings ?? [])] };
  } catch (error) {
    mapPlausibleError(error);
  }
}

/** One grouped query, paged by Plausible. */
function groupedRead(
  dimensions: Record<string, string>,
  metrics: readonly string[],
  filters: readonly unknown[],
): Parameters<typeof runReport>[0]["read"] {
  return async (client, connection, query) => {
    const result = await client.queryPage(connection.siteId, {
      metrics,
      dateRange: query.dateRange,
      dimensions: Object.keys(dimensions),
      filters,
      pagination: query.pagination,
    });
    return {
      rows: result.rows.map((row) => reportRow(row, dimensions, metrics)),
      totalRows: result.totalRows,
    };
  };
}

const LANDING_PAGE_METRICS = [
  "visitors",
  "visits",
  "bounce_rate",
  "visit_duration",
] as const;

async function getOrganicLandingPages(
  input: PageInput & { projectId: string },
) {
  return runReport({
    projectId: input.projectId,
    page: input,
    reportKind: "landing_pages",
    channel: "organic_search",
    breakdown: null,
    dimensions: { hostname: "hostName", "visit:entry_page": "landingPage" },
    metrics: LANDING_PAGE_METRICS,
    definition: ORGANIC_DEFINITION,
    // Entry pages are paths, so each hostname is read on its own and the
    // pages merged; Plausible's entry-page hostname breakdown fails on
    // Community Edition.
    async read(client, connection, query) {
      const hostnames = await client.query(connection.siteId, {
        metrics: ["visitors"],
        dateRange: query.dateRange,
        dimensions: ["event:hostname"],
        filters: [ORGANIC_FILTER],
      });
      const end = query.pagination.offset + query.pagination.limit;
      const perHost = await Promise.all(
        hostnames.slice(0, MAX_HOSTNAMES).map(async (host) => {
          const hostName = String(host["event:hostname"]);
          const result = await client.queryPage(connection.siteId, {
            metrics: LANDING_PAGE_METRICS,
            dateRange: query.dateRange,
            dimensions: ["visit:entry_page"],
            filters: [ORGANIC_FILTER, ["is", "event:hostname", [hostName]]],
            // The same order as the merge below, so a host's cut at `end`
            // breaks ties the way the merged page does.
            orderBy: [
              ["visitors", "desc"],
              ["visit:entry_page", "asc"],
            ],
            pagination: { limit: end, offset: 0 },
          });
          return {
            rows: result.rows.map((row): ReportRow & { hostName: string } => ({
              hostName,
              ...reportRow(
                row,
                { "visit:entry_page": "landingPage" },
                LANDING_PAGE_METRICS,
              ),
            })),
            totalRows: result.totalRows,
          };
        }),
      );
      const rows = perHost.flatMap((host) => host.rows);
      rows.sort(
        (a, b) =>
          (numberOrNull(b.visitors) ?? 0) - (numberOrNull(a.visitors) ?? 0) ||
          String(a.landingPage).localeCompare(String(b.landingPage)) ||
          a.hostName.localeCompare(b.hostName),
      );
      return {
        rows: rows.slice(query.pagination.offset, end),
        totalRows: perHost.reduce((sum, host) => sum + host.totalRows, 0),
        warnings:
          hostnames.length > MAX_HOSTNAMES ? ["hostnames_truncated"] : [],
      };
    },
  });
}

const ACQUISITION_DIMENSIONS: Record<
  PlausibleAcquisitionBreakdown,
  Record<string, string>
> = {
  channel_group: { "visit:channel": "channel" },
  source_medium: { "visit:source": "source", "visit:utm_medium": "utmMedium" },
  campaign: { "visit:utm_campaign": "utmCampaign" },
};

async function getTrafficAcquisition(
  input: PageInput & {
    projectId: string;
    breakdown?: PlausibleAcquisitionBreakdown;
  },
) {
  const breakdown = input.breakdown ?? "channel_group";
  const dimensions = ACQUISITION_DIMENSIONS[breakdown];
  return runReport({
    projectId: input.projectId,
    page: input,
    reportKind: "traffic_acquisition",
    channel: "all",
    breakdown,
    dimensions,
    metrics: VISIT_METRICS,
    definition: null,
    read: groupedRead(dimensions, VISIT_METRICS, []),
  });
}

const CONVERSION_METRICS = ["visitors", "events", "conversion_rate"] as const;

async function getConversions(
  input: PageInput & {
    projectId: string;
    breakdown?: PlausibleConversionBreakdown;
    channel?: PlausibleChannel;
  },
) {
  if (input.breakdown === "event_and_landing_page")
    unsupported(
      "Plausible's Stats API can't split goals by landing page. Call again with breakdown=event.",
    );
  const channel = input.channel ?? "organic_search";
  const dimensions = { "event:goal": "goal" };
  return runReport({
    projectId: input.projectId,
    page: input,
    reportKind: "conversions",
    channel,
    breakdown: "event",
    dimensions,
    metrics: CONVERSION_METRICS,
    definition:
      channel === "organic_search"
        ? `${CONVERSIONS_DEFINITION} ${ORGANIC_DEFINITION}`
        : CONVERSIONS_DEFINITION,
    read: groupedRead(
      dimensions,
      CONVERSION_METRICS,
      channel === "organic_search" ? [ORGANIC_FILTER] : [],
    ),
  });
}

async function getOrganicOverview(
  input: DateInput & { projectId: string; trend?: "daily" | "weekly" },
) {
  const connection = await requireKeyConnection(
    input.projectId,
    AnalyticsProvider.Plausible,
  );
  const dateRange = resolveReportDateRange(input, connection.timeZone);
  const range = dateRange.resolvedDateRange;
  const previousDateRange = previousPeriod(range);
  const trend = input.trend ?? "daily";
  const bucket: Record<string, string> =
    trend === "weekly" ? { "time:week": "weekStart" } : { "time:day": "date" };
  try {
    const client = await PlausibleService.clientFor(connection);
    const totals = async (period: typeof range) => {
      const rows = await client.query(connection.siteId, {
        metrics: VISIT_METRICS,
        dateRange: period,
        filters: [ORGANIC_FILTER],
      });
      return reportRow(rows[0] ?? {}, {}, VISIT_METRICS);
    };
    const [current, previous, series] = await Promise.all([
      totals(range),
      totals(previousDateRange),
      client.query(connection.siteId, {
        metrics: VISIT_METRICS,
        dateRange: range,
        dimensions: Object.keys(bucket),
        filters: [ORGANIC_FILTER],
      }),
    ]);
    const metrics = VISIT_METRICS.map(metricName);
    return {
      status: "ok" as const,
      source: keyConnectionSource(connection, AnalyticsProvider.Plausible),
      request: {
        requestedDateRange: dateRange.requestedDateRange,
        resolvedDateRange: range,
        previousDateRange,
        timeZone: connection.timeZone,
        channel: "organic_search" as const,
        trend,
      },
      definition: ORGANIC_DEFINITION,
      current,
      previous,
      comparison: Object.fromEntries(
        metrics.map((metric) => [
          metric,
          comparisonValue(
            numberOrNull(current[metric]),
            numberOrNull(previous[metric]),
          ),
        ]),
      ),
      trend: series
        .slice(0, MAX_TREND_ROWS)
        .map((row) => reportRow(row, bucket, VISIT_METRICS)),
      warnings: [
        ...dateRange.warnings,
        ...(series.length > MAX_TREND_ROWS ? ["trend_truncated"] : []),
      ],
    };
  } catch (error) {
    mapPlausibleError(error);
  }
}

export const PlausibleReportingService = {
  getOrganicOverview,
  getOrganicLandingPages,
  getTrafficAcquisition,
  getConversions,
};
export type PlausibleOverviewResult = Awaited<
  ReturnType<typeof PlausibleReportingService.getOrganicOverview>
>;
