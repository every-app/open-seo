import { timeSearch } from "@/server/lib/searchTiming";
import { shiftDate } from "@/server/features/analytics/analyticsDates";
import { ANALYTICS_PROVIDER_ADAPTERS } from "@/server/features/analytics/analyticsProviderAdapters";
import { AnalyticsConnectionService } from "@/server/features/analytics/services/AnalyticsConnectionService";
import type { DashboardMetricFormat } from "@/shared/analytics";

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

export const AnalyticsDashboardService = { getDashboardReport };
