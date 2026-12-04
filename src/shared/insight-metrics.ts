import { z } from "zod";

export const insightRangeSchema = z.enum([
  "last_7_days",
  "last_28_days",
  "last_3_months",
]);

export type InsightRange = z.infer<typeof insightRangeSchema>;

export const insightMetricCatalog = {
  "gsc.clicks": {
    label: "Cliques orgânicos",
    source: "Google Search Console",
    unit: "count",
    aggregation: "sum",
  },
  "gsc.impressions": {
    label: "Impressões",
    source: "Google Search Console",
    unit: "count",
    aggregation: "sum",
  },
  "gsc.ctr": {
    label: "CTR",
    source: "Google Search Console",
    unit: "ratio",
    aggregation: "clicks_over_impressions",
  },
  "gsc.position": {
    label: "Posição média",
    source: "Google Search Console",
    unit: "position",
    aggregation: "impression_weighted_mean",
  },
  "ga4.sessions": {
    label: "Sessões orgânicas",
    source: "Google Analytics 4",
    unit: "count",
    aggregation: "sum",
  },
  "ga4.transactions": {
    label: "Compras orgânicas",
    source: "Google Analytics 4",
    unit: "count",
    aggregation: "sum",
  },
  "ga4.purchaseRevenue": {
    label: "Receita orgânica",
    source: "Google Analytics 4",
    unit: "currency",
    aggregation: "sum",
  },
} as const;

export const insightMetricIds = [
  "gsc.clicks",
  "gsc.impressions",
  "gsc.ctr",
  "gsc.position",
  "ga4.sessions",
  "ga4.transactions",
  "ga4.purchaseRevenue",
] as const;

export type InsightMetricId = (typeof insightMetricIds)[number];

export type InsightMetric = {
  id: InsightMetricId;
  value: number | null;
  previous: number | null;
  status: "ok" | "no_data" | "not_connected" | "error";
  startDate: string;
  endDate: string;
  fetchedAt: string;
  currency?: string | null;
};
