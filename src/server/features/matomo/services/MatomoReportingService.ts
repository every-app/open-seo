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
// oxlint-disable-next-line import/no-cycle -- same cycle as the other providers' reports
import { MatomoService } from "@/server/features/matomo/services/MatomoService";
import {
  emptySegmentNote,
  isSearchRow,
  label,
  mapMatomoError,
  MAX_GOALS,
  ORGANIC_DEFINITION,
  rangeParams,
  ratio,
  readGoals,
  ROW_LIMIT,
  safeUrl,
  SEARCH_SEGMENT,
  SEGMENT_DEFINITION,
  unsupported,
  visitMetrics,
  VISIT_METRICS,
} from "@/server/features/matomo/services/matomoReportSupport";
import { AnalyticsApiError } from "@/server/lib/analyticsApiErrors";
import type { MatomoClient } from "@/server/lib/matomoClient";
import { AnalyticsProvider } from "@/shared/analytics";

type MatomoChannel = "organic_search" | "all";
type AcquisitionBreakdown = "channel_group" | "source_medium" | "campaign";
type ConversionBreakdown = "event" | "event_and_landing_page";

// Reports over Matomo's Reporting API. Matomo's "Search Engines" channel
// (referrer type `search`) is organic search. Totals and trends come from its
// channel report, which every Matomo archives. Per-page and per-goal slices
// need the `referrerType==search` segment, which Matomo serves only once it
// archives it (a segment set to be pre-processed, when browser archiving is off).

async function runReport(input: {
  projectId: string;
  page: PageInput;
  reportKind: string;
  channel: MatomoChannel;
  breakdown: string | null;
  dimensions: readonly string[];
  metrics: readonly string[];
  definition: string | null;
  /** Every row of the report, largest first. */
  read: (
    client: MatomoClient,
    connection: AnalyticsKeyConnection,
    params: Record<string, string>,
  ) => Promise<{ rows: ReportRow[]; warnings?: string[]; note?: string }>;
}) {
  const connection = await requireKeyConnection(
    input.projectId,
    AnalyticsProvider.Matomo,
  );
  const dateRange = resolveReportDateRange(input.page, connection.timeZone);
  const page = normalizePage(input.page);
  try {
    const client = await MatomoService.clientFor(connection);
    const { rows, warnings, note } = await input.read(
      client,
      connection,
      rangeParams(connection, dateRange.resolvedDateRange),
    );
    const report = pagedReport({
      connection,
      provider: AnalyticsProvider.Matomo,
      dateRange,
      page,
      reportKind: input.reportKind,
      channel: input.channel,
      breakdown: input.breakdown,
      dimensions: input.dimensions,
      metrics: input.metrics,
      definition: note
        ? `${input.definition ?? ""} ${note}`.trim()
        : input.definition,
      rows: rows.slice(page.offset, page.offset + page.limit),
      totalRowCount: rows.length,
    });
    return { ...report, warnings: [...report.warnings, ...(warnings ?? [])] };
  } catch (error) {
    mapMatomoError(error);
  }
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
    metrics: ["visits", "actions", "bounceRate", "avgVisitDuration"],
    definition: SEGMENT_DEFINITION,
    async read(client, connection, params) {
      const [site, entries] = await Promise.all([
        client.getSite(connection.siteId),
        client.report("Actions.getEntryPageUrls", {
          ...params,
          segment: SEARCH_SEGMENT,
          flat: "1",
          filter_limit: String(ROW_LIMIT),
          filter_sort_column: "entry_nb_visits",
          filter_sort_order: "desc",
        }),
      ]);
      const siteHost = safeUrl(site.main_url)?.hostname ?? "";
      const rows = entries.flatMap((row): ReportRow[] => {
        const visits = numberOrNull(row.entry_nb_visits);
        if (!visits) return [];
        const parsed = safeUrl(row.url);
        const path = parsed
          ? parsed.pathname
          : `/${label(row).replace(/^\/+/, "")}`;
        return [
          {
            hostName: parsed?.hostname ?? siteHost,
            landingPage: path,
            visits,
            actions: numberOrNull(row.entry_nb_actions),
            bounceRate: ratio(numberOrNull(row.entry_bounce_count), visits),
            avgVisitDuration: ratio(
              numberOrNull(row.entry_sum_visit_length),
              visits,
            ),
          },
        ];
      });
      rows.sort((a, b) => (Number(b.visits) || 0) - (Number(a.visits) || 0));
      const sorted = rows;
      return {
        rows: sorted,
        ...(sorted.length === 0
          ? await emptySegmentNote(client, connection)
          : {}),
      };
    },
  });
}

const ACQUISITION: Record<
  AcquisitionBreakdown,
  { method: string; dimensions: string[]; definition: string | null }
> = {
  channel_group: {
    method: "Referrers.getReferrerType",
    dimensions: ["channel"],
    definition: null,
  },
  source_medium: {
    method: "",
    dimensions: ["referrer", "channel"],
    definition:
      "Matomo's referrers: search engines, websites, social networks, AI assistants and campaigns, each with its channel. Direct visits have no referrer and aren't listed.",
  },
  campaign: {
    method: "Referrers.getCampaigns",
    dimensions: ["campaign"],
    definition:
      "Matomo's campaigns (mtm_ and utm_ parameters). Visits without a campaign aren't listed.",
  },
};

const REFERRER_REPORTS = [
  { method: "Referrers.getSearchEngines", channel: "Search Engines" },
  { method: "Referrers.getWebsites", channel: "Websites" },
  { method: "Referrers.getSocials", channel: "Social Networks" },
  {
    method: "Referrers.getAIAssistants",
    channel: "AI Assistants",
    optional: true,
  },
  { method: "Referrers.getCampaigns", channel: "Campaigns" },
];

async function getTrafficAcquisition(
  input: PageInput & { projectId: string; breakdown?: AcquisitionBreakdown },
) {
  const breakdown = input.breakdown ?? "channel_group";
  const spec = ACQUISITION[breakdown];
  return runReport({
    projectId: input.projectId,
    page: input,
    reportKind: "traffic_acquisition",
    channel: "all",
    breakdown,
    dimensions: spec.dimensions,
    metrics: VISIT_METRICS,
    definition: spec.definition,
    async read(client, _connection, params) {
      const query = {
        ...params,
        filter_limit: String(ROW_LIMIT),
        filter_sort_column: "nb_visits",
        filter_sort_order: "desc",
      };
      if (breakdown !== "source_medium") {
        const rows = await client.report(spec.method, query);
        const dimension = spec.dimensions[0] ?? "label";
        return {
          rows: rows.map((row) => ({
            [dimension]: label(row),
            ...visitMetrics(row),
          })),
        };
      }
      // Matomo lists each channel's referrers in its own report.
      const perChannel = await Promise.all(
        REFERRER_REPORTS.map(async ({ method, channel, optional }) => {
          const rows = await client
            .report(method, query)
            .catch((error: unknown) => {
              // AI assistants arrived in Matomo 6; older instances lack the method.
              if (optional && error instanceof AnalyticsApiError) return [];
              throw error;
            });
          return rows.map((row): ReportRow => ({
            referrer: label(row),
            channel,
            ...visitMetrics(row),
          }));
        }),
      );
      const rows = perChannel.flat();
      rows.sort((a, b) => (Number(b.visits) || 0) - (Number(a.visits) || 0));
      return { rows };
    },
  });
}

async function getConversions(
  input: PageInput & {
    projectId: string;
    breakdown?: ConversionBreakdown;
    channel?: MatomoChannel;
  },
) {
  if (input.breakdown === "event_and_landing_page")
    unsupported(
      "OpenSEO doesn't read Matomo's goals by landing page yet. Call again with breakdown=event.",
    );
  const channel = input.channel ?? "organic_search";
  return runReport({
    projectId: input.projectId,
    page: input,
    reportKind: "conversions",
    channel,
    breakdown: "event",
    dimensions: ["goal"],
    metrics: ["conversions", "visitsConverted", "revenue"],
    definition:
      channel === "organic_search"
        ? `Matomo goals. ${SEGMENT_DEFINITION}`
        : "Matomo goals, from every channel.",
    async read(client, connection, params) {
      const goals = await readGoals(client, connection);
      const perGoal = await Promise.all(
        goals.slice(0, MAX_GOALS).map(async (goal) => {
          const [row] = await client.report("Goals.get", {
            ...params,
            idGoal: goal.id,
            ...(channel === "organic_search"
              ? { segment: SEARCH_SEGMENT }
              : {}),
          });
          return {
            goal: goal.name,
            conversions: numberOrNull(row?.nb_conversions) ?? 0,
            visitsConverted: numberOrNull(row?.nb_visits_converted) ?? 0,
            revenue: numberOrNull(row?.revenue),
          };
        }),
      );
      perGoal.sort((a, b) => b.conversions - a.conversions);
      const sorted = perGoal;
      const warnings = goals.length > MAX_GOALS ? ["goals_truncated"] : [];
      if (goals.length === 0)
        return { rows: [], warnings, note: "This Matomo site has no goals." };
      const empty = sorted.every((row) => row.conversions === 0);
      return {
        rows: sorted,
        ...(channel === "organic_search" && empty
          ? await emptySegmentNote(client, connection)
          : {}),
        warnings,
      };
    },
  });
}

async function getOrganicOverview(
  input: DateInput & { projectId: string; trend?: "daily" | "weekly" },
) {
  const trendKind = input.trend ?? "daily";
  const connection = await requireKeyConnection(
    input.projectId,
    AnalyticsProvider.Matomo,
  );
  const tz = connection.timeZone;
  const dateRange = resolveReportDateRange(input, tz);
  const range = dateRange.resolvedDateRange;
  const previousDateRange = previousPeriod(range);
  try {
    const client = await MatomoService.clientFor(connection);
    const searchTotals = async (period: typeof range) => {
      const rows = await client.report(
        "Referrers.getReferrerType",
        rangeParams(connection, period),
      );
      return visitMetrics(rows.find(isSearchRow));
    };
    const [current, previous, byPeriod] = await Promise.all([
      searchTotals(range),
      searchTotals(previousDateRange),
      client.reportByPeriod("Referrers.getReferrerType", {
        idSite: connection.siteId,
        period: trendKind === "weekly" ? "week" : "day",
        date: `${range.startDate},${range.endDate}`,
      }),
    ]);
    const bucket = trendKind === "weekly" ? "weekStart" : "date";
    // Matomo keys each day by YYYY-MM-DD and each week by its first day.
    const trend = Object.entries(byPeriod).map(([key, rows]): ReportRow => {
      const search = rows.find(isSearchRow);
      return {
        [bucket]: key.slice(0, 10),
        visits: numberOrNull(search?.nb_visits) ?? 0,
        actions: numberOrNull(search?.nb_actions) ?? 0,
      };
    });
    trend.sort((a, b) => String(a[bucket]).localeCompare(String(b[bucket])));
    return {
      status: "ok" as const,
      source: keyConnectionSource(connection, AnalyticsProvider.Matomo),
      request: {
        requestedDateRange: dateRange.requestedDateRange,
        resolvedDateRange: range,
        previousDateRange,
        timeZone: tz,
        channel: "organic_search" as const,
        trend: trendKind,
      },
      definition:
        trendKind === "weekly"
          ? `${ORGANIC_DEFINITION} Weekly buckets are Matomo's Monday-to-Sunday weeks, so the first and last can reach outside the range.`
          : ORGANIC_DEFINITION,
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
    mapMatomoError(error);
  }
}

export const MatomoReportingService = {
  getOrganicOverview,
  getOrganicLandingPages,
  getTrafficAcquisition,
  getConversions,
};
export type MatomoOverviewResult = Awaited<
  ReturnType<typeof MatomoReportingService.getOrganicOverview>
>;
