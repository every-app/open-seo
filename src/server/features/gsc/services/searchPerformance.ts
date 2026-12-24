import type { z } from "zod";
import { AppError } from "@/server/lib/errors";
import { shiftSearchDate } from "@/shared/notifications";
import type { SearchPerformanceDateRange } from "@/types/schemas/search-performance";
import {
  GscNotConnectedError,
  GscService,
  isExpectedGrantFailure,
} from "@/server/features/gsc/services/GscService";
import {
  resolveDateRange,
  type GscDimension,
  type GscPerformanceFilter,
} from "@/server/features/gsc/searchAnalytics";
import {
  buildDailyTrend,
  previousClicksLookup,
  previousPeriod,
  sumSearchTotals,
  toDimensionRows,
} from "@/server/features/gsc/searchPerformanceReport";
import type { GscBrandedClassification } from "@/shared/gsc";
import {
  effectiveSearchScope,
  searchSupportsDevice,
  searchSupportsQueries,
  type SearchPerformanceScope,
  type SearchPerformanceTableDimension,
  type SearchPerformanceType,
  type searchPerformanceInputSchema,
  type searchPerformanceTableInputSchema,
} from "@/types/schemas/search-performance";

export function reportRange({
  dateRange,
  through,
}: {
  dateRange: SearchPerformanceDateRange;
  through?: string;
}) {
  return through && dateRange === "last_7_days"
    ? { startDate: shiftSearchDate(through, -6), endDate: through }
    : resolveDateRange({ dateRange });
}

// dimensions:["date"] returns one row per day; the longest range is ~92 days.
export const DAILY_ROW_LIMIT = 200;
const COUNTRY_ROW_LIMIT = 25;
// Each period's top rows by clicks, compared to find what changed.
export const COMPARISON_ROW_LIMIT = 1000;

export function assertSupportedDimension(
  dimension: SearchPerformanceTableDimension,
  hasQueries: boolean,
) {
  if (dimension === "query" && !hasQueries) {
    throw new AppError(
      "VALIDATION_ERROR",
      "This Search Console view does not report individual queries.",
    );
  }
}

/** Build the GSC filters shared by every call. `omit` drops one dimension's
 *  filter, for the breakdown of that same dimension (so the country dropdown
 *  keeps every option visible while one country is selected). Filters Google
 *  rejects on the active type/scope (device on Discover; query/brand outside
 *  overall Web) are dropped so leftover URL params stay harmless. */
export function buildGscFilters(
  data: {
    searchType: SearchPerformanceType;
    searchScope: SearchPerformanceScope;
    device?: string;
    country?: string;
    brand?: GscBrandedClassification;
    pageFilter?: { operator: "contains" | "equals"; expression: string };
    queryFilter?: { operator: "contains" | "equals"; expression: string };
  },
  omit?: GscDimension,
): GscPerformanceFilter[] {
  const scope = effectiveSearchScope(data.searchType, data.searchScope);
  const filters: GscPerformanceFilter[] = [];
  if (data.device && searchSupportsDevice(data.searchType))
    filters.push({
      dimension: "device",
      operator: "equals",
      expression: data.device,
    });
  if (data.pageFilter) filters.push({ dimension: "page", ...data.pageFilter });
  // Only overall Web search has queries to filter or classify. Google can't
  // combine the brand split with a query filter, so a query filter (a detail
  // sheet's own query among them) takes its place.
  if (searchSupportsQueries(data.searchType, scope)) {
    if (data.queryFilter)
      filters.push({ dimension: "query", ...data.queryFilter });
    else if (data.brand)
      filters.push({
        dimension: "brandedClassification",
        operator: "equals",
        expression: data.brand,
      });
  }
  if (data.country)
    filters.push({
      dimension: "country",
      operator: "equals",
      expression: data.country,
    });
  return omit ? filters.filter((filter) => filter.dimension !== omit) : filters;
}

/** Not connected, or a dead/denied grant (token failure or 401/403): the page
 *  renders the connect card. Other statuses (429, 5xx) are real faults. */
export async function withGscConnection<T extends Record<string, unknown>>(
  load: () => Promise<T>,
): Promise<({ connected: true } & T) | { connected: false }> {
  try {
    return { connected: true as const, ...(await load()) };
  } catch (error) {
    if (
      error instanceof GscNotConnectedError ||
      isExpectedGrantFailure(error)
    ) {
      return { connected: false as const };
    }
    throw error;
  }
}

/**
 * The Search Performance overview: current + previous-period totals, daily
 * trend, country list for the filter dropdown, and whether Google classifies
 * this property by brand. Opportunities and the queries/pages tables load
 * separately so range/page changes never re-run the overview calls. All
 * first-party GSC data, free.
 */
export async function loadSearchPerformanceReport(
  data: z.infer<typeof searchPerformanceInputSchema>,
) {
  const { startDate, endDate } = reportRange(data);
  const prev = previousPeriod(startDate, endDate);
  const projectId = data.projectId;
  const type = data.searchType;
  const scope = effectiveSearchScope(type, data.searchScope);
  const hasQueries = searchSupportsQueries(type, scope);
  const filters = buildGscFilters(data);

  return withGscConnection(async () => {
    const [current, previous, countries, brands] = await Promise.all([
      GscService.getPerformance({
        projectId,
        startDate,
        endDate,
        type,
        scope,
        dimensions: ["date"],
        filters,
        rowLimit: DAILY_ROW_LIMIT,
      }),
      GscService.getPerformance({
        projectId,
        startDate: prev.startDate,
        endDate: prev.endDate,
        type,
        scope,
        dimensions: ["date"],
        filters,
        rowLimit: DAILY_ROW_LIMIT,
      }),
      GscService.getPerformance({
        projectId,
        startDate,
        endDate,
        type,
        scope,
        dimensions: ["country"],
        filters: buildGscFilters(data, "country"),
        rowLimit: COUNTRY_ROW_LIMIT,
      }),
      // Google classifies overall Web queries only, and not under a query filter.
      hasQueries && !data.queryFilter
        ? GscService.getPerformance({
            projectId,
            startDate,
            endDate,
            type,
            scope,
            dimensions: ["brandedClassification"],
            filters: buildGscFilters(data, "brandedClassification"),
          })
        : null,
    ]);

    return {
      range: {
        startDate,
        endDate,
        prevStartDate: prev.startDate,
        prevEndDate: prev.endDate,
      },
      totals: sumSearchTotals(current.rows),
      prevTotals: sumSearchTotals(previous.rows),
      trend: buildDailyTrend(current.rows, startDate, endDate),
      prevTrend: buildDailyTrend(previous.rows, prev.startDate, prev.endDate),
      countries: toDimensionRows(countries.rows),
      // Google returns no rows for properties it doesn't classify by brand.
      brandClassified: brands ? brands.rows.length > 0 : null,
    };
  });
}

/**
 * One page of the queries or pages table, paginated server-side against GSC via
 * `startRow` so it scales to large properties. GSC returns no total count, so we
 * fetch one extra row to detect a next page. Each row also carries its clicks
 * in the previous period. All first-party GSC data, free.
 */
export async function loadSearchPerformanceTable(
  data: z.infer<typeof searchPerformanceTableInputSchema>,
) {
  const scope = effectiveSearchScope(data.searchType, data.searchScope);
  assertSupportedDimension(
    data.dimension,
    searchSupportsQueries(data.searchType, scope),
  );
  const { startDate, endDate } = reportRange(data);
  const prev = previousPeriod(startDate, endDate);
  const filters = buildGscFilters(data);
  const offset = (data.page - 1) * data.pageSize;
  const dimension = {
    projectId: data.projectId,
    type: data.searchType,
    scope,
    dimensions: [data.dimension],
    filters,
  };

  return withGscConnection(async () => {
    const [result, previous] = await Promise.all([
      GscService.getPerformance({
        ...dimension,
        startDate,
        endDate,
        // One extra row tells us whether a further page exists.
        rowLimit: data.pageSize + 1,
        startRow: offset,
      }),
      GscService.getPerformance({
        ...dimension,
        startDate: prev.startDate,
        endDate: prev.endDate,
        rowLimit: COMPARISON_ROW_LIMIT,
      }),
    ]);

    const previousClicks = previousClicksLookup(
      previous.rows,
      COMPARISON_ROW_LIMIT,
    );
    const fetched = toDimensionRows(result.rows).map((row) => ({
      ...row,
      prevClicks: previousClicks(row.key),
    }));
    const hasNextPage = fetched.length > data.pageSize;
    const rows = hasNextPage ? fetched.slice(0, data.pageSize) : fetched;

    return {
      dimension: data.dimension,
      page: data.page,
      pageSize: data.pageSize,
      hasNextPage,
      totalCount:
        !hasNextPage && (offset === 0 || rows.length > 0)
          ? offset + rows.length
          : null,
      rows,
    };
  });
}
