import { useMemo } from "react";
import type { z } from "zod";
import {
  effectiveSearchScope,
  searchSupportsDevice,
  searchSupportsQueries,
  type searchPerformanceInputSchema,
  type SearchPerformanceSearch,
} from "@/types/schemas/search-performance";
export type FilterInput = Omit<
  z.infer<typeof searchPerformanceInputSchema>,
  "projectId"
>;

export function useReportFilters(search: SearchPerformanceSearch) {
  const { type, scope } = search;
  const { range, through, device, country, brand } = search;
  const { pageText, pageMatch, queryText, queryMatch } = search;
  return useMemo(
    () =>
      buildFilterInput({
        type,
        scope,
        range,
        through,
        device,
        country,
        brand,
        pageText,
        pageMatch,
        queryText,
        queryMatch,
      }),
    [
      type,
      scope,
      range,
      through,
      device,
      country,
      brand,
      pageText,
      pageMatch,
      queryText,
      queryMatch,
    ],
  );
}

function buildFilterInput(search: SearchPerformanceSearch): FilterInput {
  const type = search.type ?? "web";
  const scope = effectiveSearchScope(type, search.scope);
  const hasQueries = searchSupportsQueries(type, scope);
  // Google rejects a device filter on Discover, so ignore one left in the URL.
  const device = searchSupportsDevice(type) ? search.device : undefined;
  // Only overall web queries are split, and never under a query filter.
  const brand = hasQueries && !search.queryText ? search.brand : undefined;
  return {
    searchType: type,
    searchScope: scope,
    dateRange: search.range ?? "last_28_days",
    through: search.range === "last_7_days" ? search.through : undefined,
    ...(device ? { device } : {}),
    ...(search.country ? { country: search.country } : {}),
    ...(brand ? { brand } : {}),
    ...(search.pageText
      ? {
          pageFilter: {
            operator: search.pageMatch ?? "contains",
            expression: search.pageText,
          },
        }
      : {}),
    ...(search.queryText && hasQueries
      ? {
          queryFilter: {
            operator: search.queryMatch ?? "contains",
            expression: search.queryText,
          },
        }
      : {}),
  };
}
