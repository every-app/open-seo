import { timeSearch } from "@/server/lib/searchTiming";
import { GscService } from "@/server/features/gsc/services/GscService";
import { GscNotConnectedError } from "@/server/lib/gscErrors";
import {
  ANALYTICS_PROVIDER_ADAPTERS,
  BusinessValueMetric,
  HostnameMatch,
} from "@/server/features/analytics/analyticsProviderAdapters";
import { AnalyticsConnectionService } from "@/server/features/analytics/services/AnalyticsConnectionService";
import {
  AnalyticsErrorCode,
  AnalyticsReportError,
} from "@/server/lib/analyticsErrors";
import {
  dateInTimeZone,
  resolveReportDateRange,
  shiftDate,
} from "@/server/features/analytics/analyticsDates";

type SearchOpportunityInput = {
  projectId: string;
  startDate?: string;
  endDate?: string;
  limit?: number;
};

type Candidate = {
  page: string;
  normalizedPage: string | null;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  joinStatus: "joined" | "gsc_only";
  // The provider's own landing-page metrics, null when GSC-only.
  analytics: Record<string, number | null> | null;
  score: number | null;
  scoreComponents: {
    demand: number;
    businessValue: number;
    reachability: number;
  } | null;
};

function resolveCombinedDates(
  input: Pick<SearchOpportunityInput, "startDate" | "endDate">,
  timeZone: string,
  now: Date,
) {
  if (!input.startDate && !input.endDate) {
    const endDate = shiftDate(dateInTimeZone(now, timeZone), -3);
    return {
      startDate: shiftDate(endDate, -27),
      endDate,
    };
  }
  return resolveReportDateRange(input, timeZone, now).resolvedDateRange;
}

function normalizePageKey(
  value: string,
  hostnameMatch: HostnameMatch,
): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "(not set)") return null;
  try {
    const url = new URL(
      trimmed.includes("://") ? trimmed : `https://${trimmed}`,
    );
    let host = url.hostname.toLowerCase();
    if (hostnameMatch === HostnameMatch.IgnoreWww)
      host = host.replace(/^www\./, "");
    const defaultPort =
      (url.protocol === "http:" && url.port === "80") ||
      (url.protocol === "https:" && url.port === "443");
    if (url.port && !defaultPort) host += `:${url.port}`;
    let path = url.pathname || "/";
    if (path.length > 1) path = path.replace(/\/+$/, "");
    return `${host}${path}`;
  } catch {
    return null;
  }
}

function percentileRanks(values: number[]): number[] {
  if (values.length === 0) return [];
  if (values.length === 1) return [1];
  return values.map((value) => {
    const lower = values.filter((candidate) => candidate < value).length;
    return lower / (values.length - 1);
  });
}

function roundComponent(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

type LandingRow = Record<string, string | number | null>;

function analyticsMetrics(row: LandingRow): Record<string, number | null> {
  return Object.fromEntries(
    Object.entries(row).flatMap(([key, value]) =>
      key === "hostName" || key === "landingPage"
        ? []
        : [
            [
              key,
              typeof value === "number" && Number.isFinite(value)
                ? value
                : null,
            ],
          ],
    ),
  );
}

async function getOpportunities(
  input: SearchOpportunityInput,
  opts: { now?: Date } = {},
) {
  const limit = input.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.ValidationError,
      "limit must be an integer from 1 to 100.",
    );
  }
  const [analytics, gscConnection] = await Promise.all([
    AnalyticsConnectionService.getProjectAnalytics(input.projectId),
    GscService.getConnection(input.projectId),
  ]);
  if (!analytics) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.NotConnected,
      "No analytics provider is connected for this project. Connect one in the project's settings.",
    );
  }
  if (!gscConnection) throw new GscNotConnectedError(input.projectId);

  const now = opts.now ?? new Date();
  const dates = resolveCombinedDates(input, analytics.timeZone, now);
  const adapter = ANALYTICS_PROVIDER_ADAPTERS[analytics.provider];
  // Both connections and their common date range are known. Neither read
  // takes any input from the other until we join pages below.
  const [gsc, landing] = await Promise.all([
    GscService.getPerformance({
      projectId: input.projectId,
      dimensions: ["page"],
      startDate: dates.startDate,
      endDate: dates.endDate,
      rowLimit: 1_000,
      startRow: 0,
      type: "web",
      dataState: "final",
    }),
    timeSearch("provider", `${analytics.provider}.landing_pages`, () =>
      adapter.readOrganicLandingPages(input.projectId, dates),
    ),
  ]);

  const analyticsByPage = new Map<string, LandingRow>();
  let invalidAnalyticsRows = 0;
  for (const row of landing.rows) {
    const host = typeof row.hostName === "string" ? row.hostName : "";
    const path = typeof row.landingPage === "string" ? row.landingPage : "";
    // GA4 reports a session with no landing page as "" or "(not set)". Joined
    // to the hostname alone it would read as the homepage.
    const key = path.startsWith("/")
      ? normalizePageKey(`${host}${path}`, adapter.hostnameMatch)
      : null;
    if (!key) {
      invalidAnalyticsRows += 1;
      continue;
    }
    analyticsByPage.set(key, row);
  }

  const candidates: Candidate[] = gsc.rows
    .filter(
      (row): row is typeof row & { position: number } =>
        typeof row.position === "number" &&
        row.position >= 4 &&
        row.position <= 20,
    )
    .map((row) => {
      const page = row.keys?.[0] ?? "";
      const normalizedPage = normalizePageKey(page, adapter.hostnameMatch);
      const matched = normalizedPage
        ? analyticsByPage.get(normalizedPage)
        : undefined;
      return {
        page,
        normalizedPage,
        clicks: row.clicks,
        impressions: row.impressions,
        ctr: row.ctr,
        position: row.position,
        joinStatus: matched ? "joined" : "gsc_only",
        analytics: matched ? analyticsMetrics(matched) : null,
        score: null,
        scoreComponents: null,
      } satisfies Candidate;
    });

  const joined = candidates.filter(
    (
      candidate,
    ): candidate is Candidate & {
      analytics: NonNullable<Candidate["analytics"]>;
    } => candidate.analytics !== null,
  );
  const metric = adapter.businessValueMetric(
    joined.map((candidate) => candidate.analytics),
  );
  const demand = percentileRanks(
    joined.map((candidate) => Math.log1p(candidate.impressions)),
  );
  const businessValue = percentileRanks(
    joined.map((candidate) => {
      const value = candidate.analytics[metric];
      if (value == null) return 0;
      return metric === BusinessValueMetric.BounceRate ? 1 - value : value;
    }),
  );
  const reachability = percentileRanks(
    joined.map((candidate) => 20 - candidate.position),
  );
  joined.forEach((candidate, index) => {
    const components = {
      demand: roundComponent(demand[index] ?? 0),
      businessValue: roundComponent(businessValue[index] ?? 0),
      reachability: roundComponent(reachability[index] ?? 0),
    };
    candidate.scoreComponents = components;
    candidate.score = Math.round(
      100 *
        (0.5 * components.demand +
          0.3 * components.businessValue +
          0.2 * components.reachability),
    );
  });
  candidates.sort((a, b) => {
    if (a.score == null && b.score != null) return 1;
    if (a.score != null && b.score == null) return -1;
    return (b.score ?? 0) - (a.score ?? 0) || b.impressions - a.impressions;
  });

  const matchedRows = joined.length;
  const unmatchedGscRows = candidates.length - matchedRows;
  const returned = candidates.slice(0, limit);
  return {
    status: "ok" as const,
    source: {
      searchConsoleSiteUrl: gsc.siteUrl,
      analytics: landing.source,
    },
    request: {
      dateRange: dates,
      limit,
      searchConsoleTimeZone: "America/Los_Angeles",
      analyticsTimeZone: landing.timeZone,
    },
    rowCount: returned.length,
    totalCandidateRows: candidates.length,
    rows: returned,
    scoring: {
      formula:
        "round(100 * (0.5 * demand + 0.3 * businessValue + 0.2 * reachability))",
      businessValueMetric: metric,
      engagementFallback: metric === BusinessValueMetric.EngagementRate,
      scoreDataLimited: landing.hasLimitedData,
    },
    coverage: {
      gscRowsConsidered: gsc.rows.length,
      analyticsRowsConsidered: landing.rows.length,
      matchedRows,
      unmatchedGscRows,
      unmatchedAnalyticsRows:
        Math.max(analyticsByPage.size - matchedRows, 0) + invalidAnalyticsRows,
    },
    truncated: {
      gsc: gsc.rows.length >= 1_000,
      analytics: landing.totalRowCount > landing.rows.length,
      candidates: returned.length < candidates.length,
    },
    warnings: [
      ...landing.warnings,
      ...(landing.timeZone === "America/Los_Angeles"
        ? []
        : ["source_time_zones_differ"]),
      // Search Console has pages but analytics recorded no organic landing
      // pages at all, which is usually a source that started collecting after
      // this window, not a URL-matching problem.
      ...(landing.rows.length === 0 && candidates.length > 0
        ? ["analytics_no_organic_landing_pages"]
        : []),
    ],
    ...(landing.reportMetadata
      ? { reportMetadata: landing.reportMetadata, quota: landing.quota }
      : {}),
  };
}

export const SearchOpportunityService = { getOpportunities };
