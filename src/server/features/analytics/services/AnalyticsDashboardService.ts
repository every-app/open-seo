import { timeSearch } from "@/server/lib/searchTiming";
import {
  dateInTimeZone,
  shiftDate,
} from "@/server/features/analytics/analyticsDates";
import { ANALYTICS_PROVIDER_ADAPTERS } from "@/server/features/analytics/analyticsProviderAdapters";
import { AnalyticsConnectionService } from "@/server/features/analytics/services/AnalyticsConnectionService";
import {
  AnalyticsProvider,
  type DashboardMetricFormat,
} from "@/shared/analytics";
import {
  Ga4ReportingService,
  type Ga4ReportInput,
} from "@/server/features/ga4/services/Ga4ReportingService";
import type { ga4DashboardInput } from "@/types/schemas/dashboard";
import type { z } from "zod";

type Row = Record<string, string | number | null> | null;

type DashboardMetric = {
  label: string;
  format: DashboardMetricFormat;
  current: number | null;
  previous: number | null;
};

function metricValue(row: Row, key: string): number | null {
  const value = row?.[key];
  return typeof value === "number" ? value : null;
}

/** Days with no organic traffic are missing from the providers' trends;
 *  zero-fill them so the chart's x-axis covers the whole range. */
function fillDailyTrend(
  days: Array<{ date: string; value: number }>,
  range: { startDate: string; endDate: string },
): Array<{ date: string; value: number }> {
  const valueByDate = new Map(days.map((day) => [day.date, day.value]));
  const filled: Array<{ date: string; value: number }> = [];
  for (
    let date = range.startDate;
    date <= range.endDate;
    date = shiftDate(date, 1)
  ) {
    filled.push({ date, value: valueByDate.get(date) ?? 0 });
  }
  return filled;
}

/** The dashboard card: organic totals against the previous period and a
 *  daily trend over the last 28 complete days, in the active
 *  provider's own metrics. */
async function getDashboardReport(projectId: string) {
  const analytics =
    await AnalyticsConnectionService.getProjectAnalytics(projectId);
  if (!analytics) return null;
  const adapter = ANALYTICS_PROVIDER_ADAPTERS[analytics.provider];
  const overview = await timeSearch(
    "provider",
    `${analytics.provider}.dashboard`,
    () => adapter.readDashboardOverview(projectId),
  );
  return {
    provider: analytics.provider,
    siteName: overview.siteName,
    // The first headline number, which the card's empty state checks.
    headline: metricValue(overview.current, adapter.dashboardMetrics[0].key),
    metrics: adapter.dashboardMetrics.map(
      (metric): DashboardMetric => ({
        label: metric.label,
        format: metric.format,
        current: metricValue(overview.current, metric.key),
        previous: metricValue(overview.previous, metric.key),
      }),
    ),
    trendLabel: adapter.trendLabel,
    trend: fillDailyTrend(overview.dailyTrend, overview.range),
  };
}

type DetailInput = z.infer<typeof ga4DashboardInput>;

function reportOptions(
  view: DetailInput["view"],
): Omit<Ga4ReportInput, "projectId"> {
  switch (view) {
    case "channel_group":
    case "source_medium":
    case "campaign":
      return {
        kind: "traffic_acquisition",
        acquisitionBreakdown: view,
        channel: "all",
      };
    case "device":
    case "country":
    case "new_vs_returning":
      return { kind: "audience_breakdown", audienceBreakdown: view };
    case "event":
    case "event_and_landing_page":
      return { kind: "key_events", breakdown: view };
    case "site_search":
      return { kind: view, channel: "all" };
    case "item":
      return { kind: "ecommerce_performance", ecommerceBreakdown: view };
    case "landing_pages":
    case "page_performance":
      return { kind: view };
  }
}

async function getGa4Details({
  projectId,
  view,
  channel,
  days,
  page,
}: DetailInput) {
  const active =
    await AnalyticsConnectionService.getProjectAnalytics(projectId);
  if (active?.provider !== AnalyticsProvider.GoogleAnalytics) return null;
  const endDate = shiftDate(dateInTimeZone(new Date(), active.timeZone), -1);
  const limit = 25;
  const report = await Ga4ReportingService.runReport({
    projectId,
    channel,
    ...reportOptions(view),
    startDate: shiftDate(endDate, 1 - days),
    endDate,
    limit,
    offset: (page - 1) * limit,
  });
  return {
    property: report.source.propertyDisplayName,
    ...report.request.resolvedDateRange,
    dimensions: report.request.dimensions,
    metrics: report.request.metrics,
    currency: report.request.currencyCode,
    limited: report.reportMetadata.hasLimitedData,
    rows: report.rows,
    total: report.totalRowCount,
    pages: Math.ceil(report.totalRowCount / limit),
  };
}

export const AnalyticsDashboardService = { getDashboardReport, getGa4Details };
