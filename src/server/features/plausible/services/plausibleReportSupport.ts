import { mapApiKeyProviderError } from "@/server/features/analytics/apiKeyProviderErrors";
import type { ReportRow } from "@/server/features/analytics/keyProviderReports";
import {
  AnalyticsErrorCode,
  AnalyticsReportError,
} from "@/server/lib/analyticsErrors";
import type { PlausibleRow } from "@/server/lib/plausibleClient";
import { AnalyticsProvider } from "@/shared/analytics";

// What every Plausible report shares: how it decides what counts as organic
// search, its metric names and error mapping.

export const ORGANIC_DEFINITION =
  "Plausible's Organic Search channel: visits from a search engine with no paid click ID or paid UTM medium. It is Plausible's own grouping, so counts won't match Google Analytics exactly.";
export const CONVERSIONS_DEFINITION =
  "Plausible's goals: the custom events and page visits set up as goals for the site. Conversion rate is the share of visitors who completed each goal.";

export const ORGANIC_FILTER = ["is", "visit:channel", ["Organic Search"]];

/** Plausible's metric names, and what OpenSEO calls them in a report. */
const METRIC_NAMES: Record<string, string> = {
  visitors: "visitors",
  visits: "visits",
  pageviews: "pageviews",
  bounce_rate: "bounceRate",
  visit_duration: "visitDuration",
  events: "events",
  conversion_rate: "conversionRate",
};
// Plausible reports these as percentages; reports carry them as ratios, as
// the other providers do.
const PERCENT_METRICS = new Set(["bounce_rate", "conversion_rate"]);

export const VISIT_METRICS = [
  "visitors",
  "visits",
  "pageviews",
  "bounce_rate",
  "visit_duration",
] as const;

export function metricName(metric: string): string {
  const name = METRIC_NAMES[metric];
  if (!name) throw new Error(`No report name for Plausible metric ${metric}.`);
  return name;
}

/** A Plausible row with OpenSEO's dimension and metric names. */
export function reportRow(
  row: PlausibleRow,
  dimensions: Record<string, string>,
  metrics: readonly string[],
): ReportRow {
  return Object.fromEntries<string | number | null>([
    ...Object.entries(dimensions).map(
      ([plausible, name]): [string, string | number | null] => [
        name,
        row[plausible] ?? null,
      ],
    ),
    ...metrics.map((metric): [string, string | number | null] => {
      const value = row[metric];
      return [
        metricName(metric),
        typeof value === "number" && PERCENT_METRICS.has(metric)
          ? value / 100
          : (value ?? null),
      ];
    }),
  ]);
}

export function mapPlausibleError(error: unknown): never {
  mapApiKeyProviderError(
    error,
    AnalyticsProvider.Plausible,
    "Connect Plausible again with a Stats API key that can read this site.",
  );
}

export function unsupported(message: string): never {
  throw new AnalyticsReportError(AnalyticsErrorCode.OptionUnsupported, message);
}
