import { mozRowsUsd } from "@/shared/dataProviders";

/**
 * Moz bills rows, not calls: one row per site metrics
 * lookup, per history series, and per list item returned. Each estimate here
 * is the upper bound reserved before a call; the settle uses the rows the
 * response carried.
 */
export const mozPricing = {
  siteMetrics: () => mozRowsUsd(1),
  siteMetricsHistories: (input: {
    valuesFor: readonly string[];
    deltasFor: readonly string[];
  }) => mozRowsUsd(input.valuesFor.length + input.deltasFor.length),
  list: (input: { limit: number }) => mozRowsUsd(input.limit),
} as const;
