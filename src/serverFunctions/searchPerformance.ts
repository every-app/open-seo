import {
  reportRange,
  buildGscFilters,
  withGscConnection,
  assertSupportedDimension,
  DAILY_ROW_LIMIT,
  COMPARISON_ROW_LIMIT,
  loadSearchPerformanceReport,
  loadSearchPerformanceTable,
} from "@/server/features/gsc/services/searchPerformance";
import { createServerFn } from "@tanstack/react-start";
import { GscService } from "@/server/features/gsc/services/GscService";
import { GSC_API_MAX_ROW_LIMIT } from "@/server/features/gsc/searchAnalytics";
import {
  buildClickChanges,
  buildDailyTrend,
  buildStrikingDistanceRows,
  previousPeriod,
  sumSearchTotals,
  toDimensionRows,
} from "@/server/features/gsc/searchPerformanceReport";
import { requireProjectContext } from "@/serverFunctions/middleware";
import {
  effectiveSearchScope,
  searchSupportsQueries,
  searchPerformanceDetailInputSchema,
  searchPerformanceDimensionInputSchema,
  searchPerformanceInputSchema,
  searchPerformanceOpportunitiesInputSchema,
  searchPerformanceTableInputSchema,
} from "@/types/schemas/search-performance";

const EXPORT_ROW_LIMIT = 1000;
const RELATED_ROW_LIMIT = 10;

export const getSearchPerformanceReport = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(searchPerformanceInputSchema)
  .handler(({ data, context }) =>
    loadSearchPerformanceReport({ ...data, projectId: context.projectId }),
  );

/**
 * Opportunities (queries whose best-ranking page falls in the requested
 * position band, default 5–20), filtered server-side over GSC's top 25,000
 * query+page rows before capping at 100 by impressions. Separate from the
 * overview report so changing the position band only re-runs this single
 * Search Console call.
 */
export const getSearchPerformanceOpportunities = createServerFn({
  method: "POST",
})
  .middleware(requireProjectContext)
  .validator(searchPerformanceOpportunitiesInputSchema)
  .handler(async ({ data, context }) => {
    const scope = effectiveSearchScope(data.searchType, data.searchScope);
    assertSupportedDimension(
      "query",
      searchSupportsQueries(data.searchType, scope),
    );
    const { startDate, endDate } = reportRange(data);
    const filters = buildGscFilters(data);

    return withGscConnection(async () => {
      const queryPages = await GscService.getPerformance({
        projectId: context.projectId,
        startDate,
        endDate,
        type: data.searchType,
        scope,
        dimensions: ["query", "page"],
        filters,
        // Rows come sorted by clicks; most of the band has none, so read
        // Google's largest page to reach it.
        rowLimit: GSC_API_MAX_ROW_LIMIT,
      });

      return buildStrikingDistanceRows(queryPages.rows, {
        minPosition: data.minPosition,
        maxPosition: data.maxPosition,
      });
    });
  });

export const getSearchPerformanceTable = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(searchPerformanceTableInputSchema)
  .handler(({ data, context }) =>
    loadSearchPerformanceTable({ ...data, projectId: context.projectId }),
  );

/**
 * The full queries/pages dataset for CSV/Sheets export (capped at
 * EXPORT_ROW_LIMIT), rather than only the visible page.
 */
export const exportSearchPerformanceTable = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(searchPerformanceDimensionInputSchema)
  .handler(async ({ data, context }) => {
    const scope = effectiveSearchScope(data.searchType, data.searchScope);
    assertSupportedDimension(
      data.dimension,
      searchSupportsQueries(data.searchType, scope),
    );
    const { startDate, endDate } = reportRange(data);
    const filters = buildGscFilters(data);

    const result = await GscService.getPerformance({
      projectId: context.projectId,
      startDate,
      endDate,
      type: data.searchType,
      scope,
      dimensions: [data.dimension],
      filters,
      rowLimit: EXPORT_ROW_LIMIT,
    });

    return {
      dimension: data.dimension,
      rows: toDimensionRows(result.rows),
    };
  });

/**
 * The queries or pages that gained and lost the most clicks against the
 * previous period, under the page's filters.
 */
export const getSearchPerformanceChanges = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(searchPerformanceDimensionInputSchema)
  .handler(async ({ data, context }) => {
    const scope = effectiveSearchScope(data.searchType, data.searchScope);
    assertSupportedDimension(
      data.dimension,
      searchSupportsQueries(data.searchType, scope),
    );
    const { startDate, endDate } = reportRange(data);
    const prev = previousPeriod(startDate, endDate);
    const filters = buildGscFilters(data);
    const dimension = {
      projectId: context.projectId,
      type: data.searchType,
      scope,
      dimensions: [data.dimension],
      filters,
      rowLimit: COMPARISON_ROW_LIMIT,
    };

    return withGscConnection(async () => {
      const [current, previous] = await Promise.all([
        GscService.getPerformance({ ...dimension, startDate, endDate }),
        GscService.getPerformance({
          ...dimension,
          startDate: prev.startDate,
          endDate: prev.endDate,
        }),
      ]);
      return buildClickChanges(
        current.rows,
        previous.rows,
        COMPARISON_ROW_LIMIT,
      );
    });
  });

/**
 * One query or page under the page's filters: its totals and daily trend for
 * both periods, and the pages that rank for the query (or the queries the page
 * ranks for). Views without queries skip the related list.
 */
export const getSearchPerformanceDetail = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(searchPerformanceDetailInputSchema)
  .handler(async ({ data, context }) => {
    const scope = effectiveSearchScope(data.searchType, data.searchScope);
    const hasQueries = searchSupportsQueries(data.searchType, scope);
    assertSupportedDimension(data.dimension, hasQueries);
    const { startDate, endDate } = reportRange(data);
    const prev = previousPeriod(startDate, endDate);
    // The row's own key replaces any text filter on its dimension.
    const key = { operator: "equals" as const, expression: data.key };
    const filters = buildGscFilters({
      ...data,
      ...(data.dimension === "page"
        ? { pageFilter: key }
        : { queryFilter: key }),
    });
    const target = {
      projectId: context.projectId,
      type: data.searchType,
      scope,
    };
    const daily = {
      ...target,
      dimensions: ["date" as const],
      filters,
      rowLimit: DAILY_ROW_LIMIT,
    };

    return withGscConnection(async () => {
      const [current, previous, related] = await Promise.all([
        GscService.getPerformance({ ...daily, startDate, endDate }),
        GscService.getPerformance({
          ...daily,
          startDate: prev.startDate,
          endDate: prev.endDate,
        }),
        hasQueries
          ? GscService.getPerformance({
              ...target,
              startDate,
              endDate,
              dimensions: [data.dimension === "page" ? "query" : "page"],
              filters,
              rowLimit: RELATED_ROW_LIMIT,
            })
          : { rows: [] },
      ]);
      return {
        totals: sumSearchTotals(current.rows),
        prevTotals: sumSearchTotals(previous.rows),
        trend: buildDailyTrend(current.rows, startDate, endDate),
        prevTrend: buildDailyTrend(previous.rows, prev.startDate, prev.endDate),
        related: toDimensionRows(related.rows),
      };
    });
  });
