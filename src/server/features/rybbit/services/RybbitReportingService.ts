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
import { RybbitService } from "@/server/features/rybbit/services/RybbitService";
import {
  ACQUISITION_METRICS,
  acquisitionMetrics,
  CAMPAIGN_DEFINITION,
  CONVERSION_METRICS,
  CONVERSIONS_DEFINITION,
  goalRow,
  LANDING_PAGE_METRICS,
  landingPageMetrics,
  mapRybbitError,
  MAX_CONVERSION_PAGES,
  MAX_HOSTNAMES,
  NO_GOALS_NOTE,
  ORGANIC_DEFINITION,
  ORGANIC_FILTER,
  REFERRER_DEFINITION,
  SESSION_METRICS,
  sessionMetrics,
} from "@/server/features/rybbit/services/rybbitReportSupport";
import {
  GOALS_PAGE_SIZE,
  type RybbitFilter,
  type RybbitRange,
} from "@/server/lib/rybbitClient";
import { AnalyticsProvider } from "@/shared/analytics";

// Reports over Rybbit's stats API. Rybbit filters any report by channel and
// reads dates in the time zone it is given.

type RybbitChannel = "organic_search" | "all";
type RybbitAcquisitionBreakdown =
  | "channel_group"
  | "source_medium"
  | "campaign";
type RybbitConversionBreakdown = "event" | "event_and_landing_page";
type Client = Awaited<ReturnType<typeof RybbitService.clientFor>>;

async function runReport(input: {
  projectId: string;
  page: PageInput;
  reportKind: string;
  channel: RybbitChannel;
  breakdown: string | null;
  dimensions: readonly string[];
  metrics: readonly string[];
  definition: string | null;
  /** The report's first `end` rows at least, and how many it has in all. */
  read: (
    client: Client,
    siteId: AnalyticsKeyConnection["siteId"],
    range: RybbitRange,
    end: number,
  ) => Promise<{
    rows: ReportRow[];
    totalRows: number;
    warnings?: string[];
    /** Replaces the report's definition. */
    definition?: string;
  }>;
}) {
  const connection = await requireKeyConnection(
    input.projectId,
    AnalyticsProvider.Rybbit,
  );
  const { timeZone } = connection;
  const dateRange = resolveReportDateRange(input.page, timeZone);
  const page = normalizePage(input.page);
  const end = page.offset + page.limit;
  try {
    const client = await RybbitService.clientFor(connection);
    const { rows, totalRows, warnings, definition } = await input.read(
      client,
      connection.siteId,
      { ...dateRange.resolvedDateRange, timeZone },
      end,
    );
    const report = pagedReport({
      connection,
      provider: AnalyticsProvider.Rybbit,
      dateRange,
      page,
      reportKind: input.reportKind,
      channel: input.channel,
      breakdown: input.breakdown,
      dimensions: input.dimensions,
      metrics: input.metrics,
      definition: definition ?? input.definition,
      rows: rows.slice(page.offset, end),
      totalRowCount: totalRows,
    });
    return { ...report, warnings: [...report.warnings, ...(warnings ?? [])] };
  } catch (error) {
    mapRybbitError(error);
  }
}

/** Orders text by code unit, as Rybbit breaks ties between equal counts. */
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The first `end` landing pages, most sessions first. Rybbit's entry pages are
 * paths, each with only its most common hostname, so every hostname is read on
 * its own and the pages merged.
 */
async function readLandingPages(
  client: Client,
  siteId: string,
  range: RybbitRange,
  filters: readonly RybbitFilter[],
  end: number,
) {
  const hostnames = await client.metric(siteId, {
    parameter: "hostname",
    range,
    filters,
    limit: MAX_HOSTNAMES,
  });
  const perHost = await Promise.all(
    hostnames.rows.map(async ({ value: hostName }) => {
      const pages = await client.metric(siteId, {
        parameter: "entry_page",
        range,
        filters: [...filters, { parameter: "hostname", value: hostName }],
        limit: end,
      });
      return {
        rows: pages.rows.map((row) => ({
          hostName,
          landingPage: row.value,
          ...landingPageMetrics(row),
        })),
        totalRows: pages.totalRows,
      };
    }),
  );
  const rows = perHost.flatMap((host) => host.rows);
  rows.sort(
    (a, b) =>
      b.sessions - a.sessions ||
      compareText(a.landingPage, b.landingPage) ||
      compareText(a.hostName, b.hostName),
  );
  return {
    rows: rows.slice(0, end),
    totalRows: perHost.reduce((sum, host) => sum + host.totalRows, 0),
    warnings:
      hostnames.totalRows > MAX_HOSTNAMES ? ["hostnames_truncated"] : [],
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
    metrics: LANDING_PAGE_METRICS,
    definition: ORGANIC_DEFINITION,
    read: (client, siteId, range, end) =>
      readLandingPages(client, siteId, range, [ORGANIC_FILTER], end),
  });
}

const ACQUISITION: Record<
  RybbitAcquisitionBreakdown,
  {
    parameter: "channel" | "referrer" | "utm_campaign";
    dimension: string;
    definition: string | null;
  }
> = {
  channel_group: {
    parameter: "channel",
    dimension: "channel",
    definition: null,
  },
  source_medium: {
    parameter: "referrer",
    dimension: "referringDomain",
    definition: REFERRER_DEFINITION,
  },
  campaign: {
    parameter: "utm_campaign",
    dimension: "utmCampaign",
    definition: CAMPAIGN_DEFINITION,
  },
};

async function getTrafficAcquisition(
  input: PageInput & {
    projectId: string;
    breakdown?: RybbitAcquisitionBreakdown;
  },
) {
  const breakdown = input.breakdown ?? "channel_group";
  const { parameter, dimension, definition } = ACQUISITION[breakdown];
  return runReport({
    projectId: input.projectId,
    page: input,
    reportKind: "traffic_acquisition",
    channel: "all",
    breakdown,
    dimensions: [dimension],
    metrics: ACQUISITION_METRICS,
    definition,
    async read(client, siteId, range, end) {
      const { rows, totalRows } = await client.metric(siteId, {
        parameter,
        range,
        limit: end,
      });
      return {
        rows: rows.map((row) => ({
          [dimension]: row.value,
          ...acquisitionMetrics(row),
        })),
        totalRows,
      };
    },
  });
}

async function getConversions(
  input: PageInput & {
    projectId: string;
    breakdown?: RybbitConversionBreakdown;
    channel?: RybbitChannel;
  },
) {
  const channel = input.channel ?? "organic_search";
  const filters = channel === "organic_search" ? [ORGANIC_FILTER] : [];
  const byPage = input.breakdown === "event_and_landing_page";
  return runReport({
    projectId: input.projectId,
    page: input,
    reportKind: "conversions",
    channel,
    breakdown: input.breakdown ?? "event",
    dimensions: byPage
      ? ["hostName", "landingPage", "goal", "goalType"]
      : ["goal", "goalType"],
    metrics: CONVERSION_METRICS,
    definition: [
      CONVERSIONS_DEFINITION,
      ...(byPage
        ? [
            `Goals are read for up to ${MAX_CONVERSION_PAGES} landing pages with the most sessions, and only completed goals are listed.`,
          ]
        : []),
      ...(channel === "organic_search" ? [ORGANIC_DEFINITION] : []),
    ].join(" "),
    async read(client, siteId, range) {
      const siteGoals = await client.goals(siteId, { range, filters });
      if (siteGoals.length === 0)
        return { rows: [], totalRows: 0, definition: NO_GOALS_NOTE };
      if (!byPage) {
        const rows = siteGoals.map(goalRow);
        rows.sort((a, b) => b.conversions - a.conversions);
        return { rows, totalRows: rows.length };
      }
      if (!siteGoals.some((goal) => goal.total_conversions > 0))
        return { rows: [], totalRows: 0 };
      const requestsPerPage = Math.ceil(siteGoals.length / GOALS_PAGE_SIZE);
      const pages = await readLandingPages(
        client,
        siteId,
        range,
        filters,
        Math.floor(MAX_CONVERSION_PAGES / requestsPerPage),
      );
      const perPage = await Promise.all(
        pages.rows.map(async ({ hostName, landingPage }) => {
          const goals = await client.goals(siteId, {
            range,
            filters: [
              ...filters,
              { parameter: "hostname", value: hostName },
              { parameter: "entry_page", value: landingPage },
            ],
          });
          return goals
            .filter((goal) => goal.total_conversions > 0)
            .map((goal) => ({ hostName, landingPage, ...goalRow(goal) }));
        }),
      );
      const rows = perPage.flat();
      rows.sort((a, b) => b.conversions - a.conversions);
      return {
        rows,
        totalRows: rows.length,
        warnings: [
          ...pages.warnings,
          ...(pages.totalRows > pages.rows.length
            ? ["landing_pages_truncated"]
            : []),
        ],
      };
    },
  });
}

async function getOrganicOverview(
  input: DateInput & { projectId: string; trend?: "daily" | "weekly" },
) {
  const connection = await requireKeyConnection(
    input.projectId,
    AnalyticsProvider.Rybbit,
  );
  const { siteId, timeZone } = connection;
  const dateRange = resolveReportDateRange(input, timeZone);
  const range = dateRange.resolvedDateRange;
  const previousDateRange = previousPeriod(range);
  const trend = input.trend ?? "daily";
  const weekly = trend === "weekly";
  const organic = (period: typeof range) => ({
    range: { ...period, timeZone },
    filters: [ORGANIC_FILTER],
  });
  try {
    const client = await RybbitService.clientFor(connection);
    const [current, previous, series] = await Promise.all([
      client.overview(siteId, organic(range)).then(sessionMetrics),
      client.overview(siteId, organic(previousDateRange)).then(sessionMetrics),
      client.timeSeries(siteId, organic(range), weekly ? "week" : "day"),
    ]);
    return {
      status: "ok" as const,
      source: keyConnectionSource(connection, AnalyticsProvider.Rybbit),
      request: {
        requestedDateRange: dateRange.requestedDateRange,
        resolvedDateRange: range,
        previousDateRange,
        timeZone,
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
      // Rybbit labels each period `YYYY-MM-DD 00:00:00` in the zone it was
      // asked for; its weeks start on Sunday.
      trend: series.slice(0, MAX_TREND_ROWS).map((point): ReportRow => ({
        [weekly ? "weekStart" : "date"]: point.time.slice(0, 10),
        ...sessionMetrics(point),
      })),
      warnings: [
        ...dateRange.warnings,
        ...(series.length > MAX_TREND_ROWS ? ["trend_truncated"] : []),
      ],
    };
  } catch (error) {
    mapRybbitError(error);
  }
}

export const RybbitReportingService = {
  getOrganicOverview,
  getOrganicLandingPages,
  getTrafficAcquisition,
  getConversions,
};
export type RybbitOverviewResult = Awaited<
  ReturnType<typeof RybbitReportingService.getOrganicOverview>
>;
