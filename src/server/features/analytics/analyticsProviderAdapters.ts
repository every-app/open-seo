import { AnalyticsKeyConnectionRepository } from "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository";
import { Ga4ConnectionRepository } from "@/server/features/ga4/repositories/Ga4ConnectionRepository";
import { Ga4OrganicOverviewService } from "@/server/features/ga4/services/Ga4OrganicOverviewService";
import { Ga4ReportingService } from "@/server/features/ga4/services/Ga4ReportingService";
// oxlint-disable-next-line import/no-cycle -- existing cycle; untangle separately
import { PosthogReportingService } from "@/server/features/posthog/services/PosthogReportingService";
// oxlint-disable-next-line import/no-cycle -- existing cycle; untangle separately
import { PlausibleReportingService } from "@/server/features/plausible/services/PlausibleReportingService";
// oxlint-disable-next-line import/no-cycle -- existing cycle; untangle separately
import { MatomoReportingService } from "@/server/features/matomo/services/MatomoReportingService";
// oxlint-disable-next-line import/no-cycle -- existing cycle; untangle separately
import { UmamiReportingService } from "@/server/features/umami/services/UmamiReportingService";
import { AnalyticsProvider, DashboardMetricFormat } from "@/shared/analytics";

/**
 * What the shared analytics code needs from each provider: the dashboard
 * card, search opportunities and the settings list read providers only
 * through this record, so adding a provider means adding an entry here (the
 * type requires one) and its own client, reports and setup. The four
 * provider-neutral MCP tools dispatch through their own per-provider maps in
 * analytics-tools.ts. See docs/maintainers/adding-an-analytics-provider.md.
 */
type AnalyticsProviderAdapter = {
  /** The project's connection: what it reads and in which time zone. */
  getConnection(
    projectId: string,
  ): Promise<{ siteName: string; timeZone: string } | null>;
  /** The dashboard card's four headline numbers, in the provider's own terms. */
  dashboardMetrics: DashboardMetric[];
  /** What the dashboard card's daily chart counts. */
  trendLabel: string;
  readDashboardOverview(projectId: string): Promise<DashboardOverview>;
  /** Organic landing pages for search opportunities. */
  readOrganicLandingPages(
    projectId: string,
    dates: { startDate: string; endDate: string },
  ): Promise<OrganicLandingPages>;
  /** The landing-page metric search opportunities rank business value on. */
  businessValueMetric(
    joinedPages: Array<Record<string, number | null>>,
  ): BusinessValueMetric;
  /** How landing-page hostnames match Search Console's. */
  hostnameMatch: HostnameMatch;
};

type Row = Record<string, string | number | null>;

type DashboardMetric = {
  key: string;
  label: string;
  format: DashboardMetricFormat;
};

type DashboardOverview = {
  siteName: string;
  current: Row | null;
  previous: Row | null;
  /** Days with organic traffic, as YYYY-MM-DD; the card zero-fills the rest. */
  dailyTrend: Array<{ date: string; value: number }>;
  range: { startDate: string; endDate: string };
};

type OrganicLandingPages = {
  source: { provider: AnalyticsProvider; id: string; name: string };
  timeZone: string;
  /** hostName and landingPage, then the provider's own metrics. */
  rows: Row[];
  totalRowCount: number;
  hasLimitedData: boolean;
  warnings: string[];
  reportMetadata: unknown;
  quota: unknown;
};

/** The metric a search opportunity's business value is ranked on. */
export enum BusinessValueMetric {
  SessionKeyEventRate = "sessionKeyEventRate",
  EngagementRate = "engagementRate",
  /** Lower is better. */
  BounceRate = "bounceRate",
  Visits = "visits",
}

/** How search opportunities match a landing page's hostname to Search Console's. */
export enum HostnameMatch {
  Exact = "exact",
  /** The provider records hostnames without `www.`. */
  IgnoreWww = "ignore_www",
}

function dailyTrend(
  rows: Row[],
  metric: string,
  readDate: (row: Row) => string | null,
): Array<{ date: string; value: number }> {
  return rows.flatMap((row) => {
    const date = readDate(row);
    const value = row[metric];
    return date && typeof value === "number" ? [{ date, value }] : [];
  });
}

const isoDate = (row: Row) => (typeof row.date === "string" ? row.date : null);

const count = DashboardMetricFormat.Count;
const percent = DashboardMetricFormat.Percent;

export const ANALYTICS_PROVIDER_ADAPTERS: Record<
  AnalyticsProvider,
  AnalyticsProviderAdapter
> = {
  [AnalyticsProvider.GoogleAnalytics]: {
    async getConnection(projectId) {
      const connection =
        await Ga4ConnectionRepository.getByProjectId(projectId);
      return connection
        ? {
            siteName: connection.propertyDisplayName,
            timeZone: connection.propertyTimeZone,
          }
        : null;
    },
    dashboardMetrics: [
      { key: "sessions", label: "Sessions", format: count },
      { key: "activeUsers", label: "Active users", format: count },
      { key: "engagementRate", label: "Engagement rate", format: percent },
      { key: "keyEvents", label: "Key events", format: count },
    ],
    trendLabel: "Sessions",
    async readDashboardOverview(projectId) {
      const overview = await Ga4OrganicOverviewService.getOrganicOverview({
        projectId,
      });
      return {
        siteName: overview.source.propertyDisplayName,
        current: overview.current,
        previous: overview.previous,
        // GA4's `date` dimension is YYYYMMDD.
        dailyTrend: dailyTrend(overview.trend, "sessions", (row) =>
          typeof row.date === "string"
            ? `${row.date.slice(0, 4)}-${row.date.slice(4, 6)}-${row.date.slice(6, 8)}`
            : null,
        ),
        range: overview.request.resolvedDateRange,
      };
    },
    async readOrganicLandingPages(projectId, dates) {
      const report = await Ga4ReportingService.runReport({
        projectId,
        ...dates,
        limit: 1_000,
        offset: 0,
        kind: "landing_pages",
        channel: "organic_search",
      });
      return {
        source: {
          provider: AnalyticsProvider.GoogleAnalytics,
          id: report.source.propertyId,
          name: report.source.propertyDisplayName,
        },
        timeZone: report.request.propertyTimeZone,
        rows: report.rows,
        totalRowCount: report.totalRowCount,
        hasLimitedData: report.reportMetadata.hasLimitedData,
        warnings: report.warnings,
        reportMetadata: report.reportMetadata,
        quota: report.quota,
      };
    },
    // Key events where any matched page converted, otherwise engagement.
    businessValueMetric: (pages) =>
      pages.length > 0 && pages.every((page) => !page.sessionKeyEventRate)
        ? BusinessValueMetric.EngagementRate
        : BusinessValueMetric.SessionKeyEventRate,
    hostnameMatch: HostnameMatch.Exact,
  },
  [AnalyticsProvider.PostHog]: {
    async getConnection(projectId) {
      const connection = await AnalyticsKeyConnectionRepository.getByProjectId(
        projectId,
        AnalyticsProvider.PostHog,
      );
      return connection
        ? { siteName: connection.siteName, timeZone: connection.timeZone }
        : null;
    },
    dashboardMetrics: [
      { key: "sessions", label: "Sessions", format: count },
      { key: "visitors", label: "Visitors", format: count },
      { key: "pageviews", label: "Pageviews", format: count },
      { key: "bounceRate", label: "Bounce rate", format: percent },
    ],
    trendLabel: "Sessions",
    async readDashboardOverview(projectId) {
      const overview = await PosthogReportingService.getOrganicOverview({
        projectId,
      });
      return {
        siteName: overview.source.name,
        current: overview.current,
        previous: overview.previous,
        dailyTrend: dailyTrend(overview.trend, "sessions", isoDate),
        range: overview.request.resolvedDateRange,
      };
    },
    async readOrganicLandingPages(projectId, dates) {
      const report = await PosthogReportingService.getOrganicLandingPages({
        projectId,
        ...dates,
        limit: 1_000,
        offset: 0,
      });
      return {
        source: {
          provider: AnalyticsProvider.PostHog,
          id: report.source.id,
          name: report.source.name,
        },
        timeZone: report.request.timeZone,
        rows: report.rows,
        totalRowCount: report.totalRowCount,
        hasLimitedData: false,
        warnings: report.warnings,
        reportMetadata: null,
        quota: null,
      };
    },
    // PostHog has no conversion flag.
    businessValueMetric: () => BusinessValueMetric.BounceRate,
    hostnameMatch: HostnameMatch.Exact,
  },
  [AnalyticsProvider.Umami]: {
    async getConnection(projectId) {
      const connection = await AnalyticsKeyConnectionRepository.getByProjectId(
        projectId,
        AnalyticsProvider.Umami,
      );
      return connection
        ? { siteName: connection.siteName, timeZone: connection.timeZone }
        : null;
    },
    dashboardMetrics: [
      { key: "visits", label: "Visits", format: count },
      { key: "visitors", label: "Visitors", format: count },
      { key: "pageviews", label: "Pageviews", format: count },
      { key: "bounceRate", label: "Bounce rate", format: percent },
    ],
    // Umami's daily series counts visitors, not visits.
    trendLabel: "Visitors",
    async readDashboardOverview(projectId) {
      const overview = await UmamiReportingService.getOrganicOverview({
        projectId,
      });
      return {
        siteName: overview.source.name,
        current: overview.current,
        previous: overview.previous,
        dailyTrend: dailyTrend(overview.trend, "visitors", isoDate),
        range: overview.request.resolvedDateRange,
      };
    },
    async readOrganicLandingPages(projectId, dates) {
      const report = await UmamiReportingService.getOrganicLandingPages({
        projectId,
        ...dates,
        limit: 1_000,
        offset: 0,
      });
      return {
        source: {
          provider: AnalyticsProvider.Umami,
          id: report.source.id,
          name: report.source.name,
        },
        timeZone: report.request.timeZone,
        rows: report.rows,
        totalRowCount: report.totalRowCount,
        hasLimitedData: false,
        warnings: report.warnings,
        reportMetadata: null,
        quota: null,
      };
    },
    // Umami has no conversion flag, and no bounce rate per organic page.
    businessValueMetric: () => BusinessValueMetric.Visits,
    hostnameMatch: HostnameMatch.Exact,
  },
  [AnalyticsProvider.Plausible]: {
    async getConnection(projectId) {
      const connection = await AnalyticsKeyConnectionRepository.getByProjectId(
        projectId,
        AnalyticsProvider.Plausible,
      );
      return connection
        ? { siteName: connection.siteName, timeZone: connection.timeZone }
        : null;
    },
    dashboardMetrics: [
      { key: "visits", label: "Visits", format: count },
      { key: "visitors", label: "Visitors", format: count },
      { key: "pageviews", label: "Pageviews", format: count },
      { key: "bounceRate", label: "Bounce rate", format: percent },
    ],
    trendLabel: "Visits",
    async readDashboardOverview(projectId) {
      const overview = await PlausibleReportingService.getOrganicOverview({
        projectId,
      });
      return {
        siteName: overview.source.name,
        current: overview.current,
        previous: overview.previous,
        dailyTrend: dailyTrend(overview.trend, "visits", isoDate),
        range: overview.request.resolvedDateRange,
      };
    },
    async readOrganicLandingPages(projectId, dates) {
      const report = await PlausibleReportingService.getOrganicLandingPages({
        projectId,
        ...dates,
        limit: 1_000,
        offset: 0,
      });
      return {
        source: {
          provider: AnalyticsProvider.Plausible,
          id: report.source.id,
          name: report.source.name,
        },
        timeZone: report.request.timeZone,
        rows: report.rows,
        totalRowCount: report.totalRowCount,
        hasLimitedData: false,
        warnings: report.warnings,
        reportMetadata: null,
        quota: null,
      };
    },
    // Plausible's landing pages carry no goal conversions.
    businessValueMetric: () => BusinessValueMetric.BounceRate,
    hostnameMatch: HostnameMatch.IgnoreWww,
  },
  [AnalyticsProvider.Matomo]: {
    async getConnection(projectId) {
      const connection = await AnalyticsKeyConnectionRepository.getByProjectId(
        projectId,
        AnalyticsProvider.Matomo,
      );
      return connection
        ? { siteName: connection.siteName, timeZone: connection.timeZone }
        : null;
    },
    dashboardMetrics: [
      { key: "visits", label: "Visits", format: count },
      { key: "actions", label: "Actions", format: count },
      { key: "bounceRate", label: "Bounce rate", format: percent },
      { key: "visitsConverted", label: "Converted visits", format: count },
    ],
    trendLabel: "Visits",
    async readDashboardOverview(projectId) {
      const overview = await MatomoReportingService.getOrganicOverview({
        projectId,
      });
      return {
        siteName: overview.source.name,
        current: overview.current,
        previous: overview.previous,
        dailyTrend: dailyTrend(overview.trend, "visits", isoDate),
        range: overview.request.resolvedDateRange,
      };
    },
    async readOrganicLandingPages(projectId, dates) {
      const report = await MatomoReportingService.getOrganicLandingPages({
        projectId,
        ...dates,
        limit: 1_000,
        offset: 0,
      });
      return {
        source: {
          provider: AnalyticsProvider.Matomo,
          id: report.source.id,
          name: report.source.name,
        },
        timeZone: report.request.timeZone,
        rows: report.rows,
        totalRowCount: report.totalRowCount,
        hasLimitedData: false,
        warnings: report.warnings,
        reportMetadata: null,
        quota: null,
      };
    },
    // Goals per organic landing page aren't read yet; Matomo has bounce rate.
    businessValueMetric: () => BusinessValueMetric.BounceRate,
    hostnameMatch: HostnameMatch.Exact,
  },
};
