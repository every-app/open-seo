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
import { UmamiService } from "@/server/features/umami/services/UmamiService";
import {
  CONVERSIONS_DEFINITION,
  countMetrics,
  COUNT_METRICS,
  CAMPAIGN_DEFINITION,
  REFERRER_DEFINITION,
  mapUmamiError,
  MAX_HOSTNAMES,
  ORGANIC_CHANNEL,
  ORGANIC_DEFINITION,
  ROW_LIMIT,
  SEARCH_REFERRER_DEFINITION,
  SEARCH_REFERRER_FILTERS,
  umamiRange,
  unsupported,
  visitMetrics,
  VISIT_METRICS,
} from "@/server/features/umami/services/umamiReportSupport";
import type { UmamiMetricRow, UmamiRange } from "@/server/lib/umamiClient";
import { AnalyticsProvider } from "@/shared/analytics";

// Reports over Umami's metrics API. Umami groups visits into channels but
// can't filter by one, so the Organic Search totals come from its channel
// breakdown, and the per-page and per-day slices filter on the same search
// engine referrers its channel uses.

type UmamiChannel = "organic_search" | "all";
type UmamiAcquisitionBreakdown = "channel_group" | "source_medium" | "campaign";
type UmamiConversionBreakdown = "event" | "event_and_landing_page";

async function runReport(input: {
  projectId: string;
  page: PageInput;
  reportKind: string;
  channel: UmamiChannel;
  breakdown: string | null;
  dimensions: readonly string[];
  metrics: readonly string[];
  definition: string | null;
  /** Every row of the report, largest first. */
  read: (
    client: Awaited<ReturnType<typeof UmamiService.clientFor>>,
    connection: AnalyticsKeyConnection,
    range: UmamiRange,
  ) => Promise<{ rows: ReportRow[]; warnings?: string[] }>;
}) {
  const connection = await requireKeyConnection(
    input.projectId,
    AnalyticsProvider.Umami,
  );
  const dateRange = resolveReportDateRange(input.page, connection.timeZone);
  const page = normalizePage(input.page);
  try {
    const client = await UmamiService.clientFor(connection);
    const { rows, warnings } = await input.read(
      client,
      connection,
      umamiRange(dateRange.resolvedDateRange, connection.timeZone),
    );
    const report = pagedReport({
      connection,
      provider: AnalyticsProvider.Umami,
      dateRange,
      page,
      reportKind: input.reportKind,
      channel: input.channel,
      breakdown: input.breakdown,
      dimensions: input.dimensions,
      metrics: input.metrics,
      definition: input.definition,
      rows: rows.slice(page.offset, page.offset + page.limit),
      totalRowCount: rows.length,
    });
    return { ...report, warnings: [...report.warnings, ...(warnings ?? [])] };
  } catch (error) {
    mapUmamiError(error);
  }
}

/** Rows of one metrics breakdown: `dimension` named from Umami's `name`. */
function breakdownRows(
  rows: UmamiMetricRow[],
  dimension: string,
  metrics: (row: UmamiMetricRow) => ReportRow,
) {
  return {
    rows: rows.map((row) => ({ [dimension]: row.name, ...metrics(row) })),
  };
}

async function getOrganicLandingPages(
  input: PageInput & { projectId: string },
) {
  return runReport({
    projectId: input.projectId,
    page: input,
    reportKind: "landing_pages",
    channel: "organic_search",
    breakdown: null,
    dimensions: ["hostName", "landingPage"],
    metrics: COUNT_METRICS,
    definition: SEARCH_REFERRER_DEFINITION,
    // Umami's entry pages are paths, so each hostname is read on its own.
    async read(client, connection, range) {
      const hostnames = await client.metrics(connection.siteId, {
        type: "hostname",
        range,
        limit: MAX_HOSTNAMES + 1,
        filters: SEARCH_REFERRER_FILTERS,
      });
      const perHost = await Promise.all(
        hostnames.slice(0, MAX_HOSTNAMES).map(async (host) => {
          const entries = await client.metrics(connection.siteId, {
            type: "entry",
            range,
            limit: ROW_LIMIT,
            filters: {
              ...SEARCH_REFERRER_FILTERS,
              hostname: `eq.${host.name}`,
            },
          });
          return entries.map((entry) => ({
            hostName: host.name,
            landingPage: entry.name,
            ...countMetrics(entry),
          }));
        }),
      );
      const rows = perHost.flat();
      rows.sort(
        (a, b) =>
          (b.visits ?? 0) - (a.visits ?? 0) ||
          a.hostName.localeCompare(b.hostName) ||
          a.landingPage.localeCompare(b.landingPage),
      );
      return {
        rows,
        warnings:
          hostnames.length > MAX_HOSTNAMES ? ["hostnames_truncated"] : [],
      };
    },
  });
}

const ACQUISITION: Record<
  UmamiAcquisitionBreakdown,
  {
    type: string;
    dimension: string;
    metrics: readonly string[];
    definition: string | null;
  }
> = {
  channel_group: {
    type: "channel",
    dimension: "channel",
    metrics: VISIT_METRICS,
    definition: null,
  },
  source_medium: {
    type: "referrer",
    dimension: "referringDomain",
    metrics: COUNT_METRICS,
    definition: REFERRER_DEFINITION,
  },
  campaign: {
    type: "utmCampaign",
    dimension: "utmCampaign",
    metrics: COUNT_METRICS,
    definition: CAMPAIGN_DEFINITION,
  },
};

async function getTrafficAcquisition(
  input: PageInput & {
    projectId: string;
    breakdown?: UmamiAcquisitionBreakdown;
  },
) {
  const breakdown = input.breakdown ?? "channel_group";
  const spec = ACQUISITION[breakdown];
  return runReport({
    projectId: input.projectId,
    page: input,
    reportKind: "traffic_acquisition",
    channel: "all",
    breakdown,
    dimensions: [spec.dimension],
    metrics: spec.metrics,
    definition: spec.definition,
    async read(client, connection, range) {
      const rows = await client.metrics(connection.siteId, {
        type: spec.type,
        range,
        limit: ROW_LIMIT,
      });
      return breakdownRows(
        rows,
        spec.dimension,
        breakdown === "channel_group" ? visitMetrics : countMetrics,
      );
    },
  });
}

async function getConversions(
  input: PageInput & {
    projectId: string;
    breakdown?: UmamiConversionBreakdown;
    channel?: UmamiChannel;
  },
) {
  if ((input.channel ?? "organic_search") === "organic_search")
    unsupported(
      "Umami can't split custom events by channel. Call again with channel=all.",
    );
  if (input.breakdown === "event_and_landing_page")
    unsupported(
      "Umami can't split custom events by landing page. Call again with breakdown=event.",
    );
  return runReport({
    projectId: input.projectId,
    page: input,
    reportKind: "conversions",
    channel: "all",
    breakdown: "event",
    dimensions: ["eventName"],
    metrics: ["eventCount", "visitors"],
    definition: CONVERSIONS_DEFINITION,
    async read(client, connection, range) {
      const rows = await client.metrics(connection.siteId, {
        type: "event",
        range,
        limit: ROW_LIMIT,
      });
      // For events Umami's `pageviews` is the number of times each fired.
      return breakdownRows(rows, "eventName", (row) => ({
        eventCount: numberOrNull(row.pageviews),
        visitors: numberOrNull(row.visitors),
      }));
    },
  });
}

async function getOrganicOverview(
  input: DateInput & { projectId: string; trend?: "daily" | "weekly" },
) {
  if (input.trend === "weekly")
    unsupported(
      "Umami reports organic visits by day only. Call again with trend=daily.",
    );
  const connection = await requireKeyConnection(
    input.projectId,
    AnalyticsProvider.Umami,
  );
  const tz = connection.timeZone;
  const dateRange = resolveReportDateRange(input, tz);
  const range = dateRange.resolvedDateRange;
  const previousDateRange = previousPeriod(range);
  try {
    const client = await UmamiService.clientFor(connection);
    const organicTotals = async (period: typeof range) => {
      const channels = await client.metrics(connection.siteId, {
        type: "channel",
        range: umamiRange(period, tz),
        limit: ROW_LIMIT,
      });
      return visitMetrics(channels.find((row) => row.name === ORGANIC_CHANNEL));
    };
    const [current, previous, series] = await Promise.all([
      organicTotals(range),
      organicTotals(previousDateRange),
      client.dailyPageviews(connection.siteId, {
        range: umamiRange(range, tz),
        filters: SEARCH_REFERRER_FILTERS,
      }),
    ]);
    // Umami labels each day `YYYY-MM-DDT00:00:00Z` in the zone it was asked for.
    // Umami's `sessions` series counts distinct visitors per day.
    const trend = series.sessions.map((point): ReportRow => ({
      date: point.x.slice(0, 10),
      visitors: point.y,
    }));
    return {
      status: "ok" as const,
      source: keyConnectionSource(connection, AnalyticsProvider.Umami),
      request: {
        requestedDateRange: dateRange.requestedDateRange,
        resolvedDateRange: range,
        previousDateRange,
        timeZone: tz,
        channel: "organic_search" as const,
        trend: "daily" as const,
      },
      definition: `${ORGANIC_DEFINITION} The daily trend counts visitors from those search engines: ${SEARCH_REFERRER_DEFINITION}`,
      current,
      previous,
      comparison: Object.fromEntries(
        VISIT_METRICS.map((metric) => [
          metric,
          comparisonValue(
            numberOrNull(current[metric]),
            numberOrNull(previous[metric]),
          ),
        ]),
      ),
      trend: trend.slice(0, MAX_TREND_ROWS),
      warnings: [
        ...dateRange.warnings,
        ...(trend.length > MAX_TREND_ROWS ? ["trend_truncated"] : []),
      ],
    };
  } catch (error) {
    mapUmamiError(error);
  }
}

export const UmamiReportingService = {
  getOrganicOverview,
  getOrganicLandingPages,
  getTrafficAcquisition,
  getConversions,
};
export type UmamiOverviewResult = Awaited<
  ReturnType<typeof UmamiReportingService.getOrganicOverview>
>;
