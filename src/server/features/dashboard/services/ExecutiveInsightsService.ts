import { Ga4ConnectionRepository } from "@/server/features/ga4/repositories/Ga4ConnectionRepository";
import { Ga4OrganicOverviewService } from "@/server/features/ga4/services/Ga4OrganicOverviewService";
import { GscConnectionRepository } from "@/server/features/gsc/repositories/GscConnectionRepository";
import { GscService } from "@/server/features/gsc/services/GscService";
import {
  previousPeriod,
  sumSearchTotals,
} from "@/server/features/gsc/searchPerformanceReport";
import { resolveDateRange } from "@/server/features/gsc/searchAnalytics";
import type {
  InsightMetric,
  InsightMetricId,
  InsightRange,
} from "@/shared/insight-metrics";

type SourceStatus = "ok" | "no_data" | "not_connected" | "error";

function metric(
  id: InsightMetricId,
  current: number | null,
  previous: number | null,
  status: SourceStatus,
  range: { startDate: string; endDate: string; currency?: string | null },
): InsightMetric {
  return {
    id,
    value: current,
    previous,
    status,
    startDate: range.startDate,
    endDate: range.endDate,
    fetchedAt: new Date().toISOString(),
    ...(range.currency === undefined ? {} : { currency: range.currency }),
  };
}

function numberField(
  row: Record<string, string | number | null> | null,
  name: string,
): number | null {
  const value = row?.[name];
  return typeof value === "number" ? value : null;
}

async function gscMetrics(
  projectId: string,
  range: { startDate: string; endDate: string },
): Promise<InsightMetric[]> {
  const ids = [
    "gsc.clicks",
    "gsc.impressions",
    "gsc.ctr",
    "gsc.position",
  ] as const;
  const connected = await GscConnectionRepository.getByProjectId(projectId);
  if (!connected)
    return ids.map((id) => metric(id, null, null, "not_connected", range));

  try {
    const previous = previousPeriod(range.startDate, range.endDate);
    const [currentRows, previousRows] = await Promise.all([
      GscService.getPerformance({
        projectId,
        ...range,
        type: "web",
        dimensions: ["date"],
        rowLimit: 100,
        dataState: "final",
      }),
      GscService.getPerformance({
        projectId,
        ...previous,
        type: "web",
        dimensions: ["date"],
        rowLimit: 100,
        dataState: "final",
      }),
    ]);
    const current = sumSearchTotals(currentRows.rows);
    const before = sumSearchTotals(previousRows.rows);
    const status = currentRows.rows.length ? "ok" : "no_data";
    return [
      metric("gsc.clicks", current.clicks, before.clicks, status, range),
      metric(
        "gsc.impressions",
        current.impressions,
        before.impressions,
        status,
        range,
      ),
      metric(
        "gsc.ctr",
        currentRows.rows.length ? current.ctr : null,
        previousRows.rows.length ? before.ctr : null,
        status,
        range,
      ),
      metric(
        "gsc.position",
        currentRows.rows.length ? current.position : null,
        previousRows.rows.length ? before.position : null,
        status,
        range,
      ),
    ];
  } catch {
    return ids.map((id) => metric(id, null, null, "error", range));
  }
}

async function ga4Metrics(
  projectId: string,
  range: { startDate: string; endDate: string },
): Promise<InsightMetric[]> {
  const ids = [
    "ga4.sessions",
    "ga4.transactions",
    "ga4.purchaseRevenue",
  ] as const;
  const connection = await Ga4ConnectionRepository.getByProjectId(projectId);
  if (!connection)
    return ids.map((id) => metric(id, null, null, "not_connected", range));

  try {
    const report = await Ga4OrganicOverviewService.getOrganicOverview({
      projectId,
      ...range,
    });
    const effectiveRange = report.request.resolvedDateRange;
    const status = report.current ? "ok" : "no_data";
    return ids.map((id) => {
      const field = id.split(".")[1];
      return metric(
        id,
        numberField(report.current, field),
        numberField(report.previous, field),
        status,
        {
          ...effectiveRange,
          ...(id === "ga4.purchaseRevenue"
            ? { currency: connection.propertyCurrencyCode ?? null }
            : {}),
        },
      );
    });
  } catch {
    return ids.map((id) => metric(id, null, null, "error", range));
  }
}

async function getExecutiveInsights(
  projectId: string,
  dateRange: InsightRange,
  canReadCommercial: boolean,
) {
  const range = resolveDateRange({ dateRange });
  const [gsc, ga4] = await Promise.all([
    gscMetrics(projectId, range),
    ga4Metrics(projectId, range),
  ]);
  return {
    range,
    metrics: [
      ...gsc,
      ...ga4.filter(
        (item) => canReadCommercial || item.id !== "ga4.purchaseRevenue",
      ),
    ],
  };
}

export const ExecutiveInsightsService = { getExecutiveInsights };
