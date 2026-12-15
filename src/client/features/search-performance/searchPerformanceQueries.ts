import { useEffect, useMemo } from "react";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { googleConnectionOptions } from "@/client/features/integrations/googleProviders";
import {
  getSearchPerformanceChanges,
  getSearchPerformanceDetail,
  getSearchPerformanceOpportunities,
  getSearchPerformanceReport,
  getSearchPerformanceTable,
} from "@/serverFunctions/searchPerformance";
import {
  effectiveSearchScope,
  SEARCH_PERFORMANCE_DEFAULT_PAGE_SIZE,
  searchSupportsDevice,
  searchSupportsQueries,
  type OpportunityPositionRange,
  type searchPerformanceInputSchema,
  type SearchPerformanceSearch,
  type SearchPerformanceTab,
  type SearchPerformanceTableDimension,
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

function reportQueryOptions(projectId: string, filterInput: FilterInput) {
  return queryOptions({
    queryKey: ["searchPerformance", projectId, filterInput],
    queryFn: () =>
      getSearchPerformanceReport({ data: { ...filterInput, projectId } }),
  });
}

function opportunitiesQueryOptions(
  projectId: string,
  filterInput: FilterInput,
  positionRange: OpportunityPositionRange,
) {
  return queryOptions({
    queryKey: [
      "searchPerformanceOpportunities",
      projectId,
      filterInput,
      positionRange,
    ],
    queryFn: () =>
      getSearchPerformanceOpportunities({
        data: { ...filterInput, ...positionRange, projectId },
      }),
  });
}

// Shared by the live table and prefetch so the query key and request agree.
function tableQueryOptions(
  projectId: string,
  dimension: SearchPerformanceTableDimension,
  page: number,
  pageSize: number,
  filterInput: FilterInput,
) {
  return queryOptions({
    queryKey: [
      "searchPerformanceTable",
      projectId,
      dimension,
      page,
      pageSize,
      filterInput,
    ],
    queryFn: () =>
      getSearchPerformanceTable({
        data: { dimension, page, pageSize, ...filterInput, projectId },
      }),
  });
}

export function changesQueryOptions(
  projectId: string,
  dimension: SearchPerformanceTableDimension,
  filterInput: FilterInput,
) {
  return queryOptions({
    queryKey: ["searchPerformanceChanges", projectId, dimension, filterInput],
    queryFn: () =>
      getSearchPerformanceChanges({
        data: { dimension, ...filterInput, projectId },
      }),
  });
}

/** One query or page, opened from a row. */
export type DetailSelection = {
  dimension: SearchPerformanceTableDimension;
  key: string;
};

export function detailQueryOptions(
  projectId: string,
  selection: DetailSelection,
  filterInput: FilterInput,
) {
  return queryOptions({
    queryKey: ["searchPerformanceDetail", projectId, selection, filterInput],
    queryFn: () =>
      getSearchPerformanceDetail({
        data: { ...selection, ...filterInput, projectId },
      }),
  });
}

/** Coordinates the GSC Insights page's queries: connection, overview report,
 *  opportunities (running in parallel on load), and the active Queries/Pages
 *  table with first-page prefetch. */
export function useSearchPerformanceQueries({
  projectId,
  filterInput,
  positionRange,
  hasQueries,
  tab,
  dimension,
  page,
  pageSize,
}: {
  projectId: string;
  filterInput: FilterInput;
  positionRange: OpportunityPositionRange;
  hasQueries: boolean;
  tab: SearchPerformanceTab;
  dimension: SearchPerformanceTableDimension;
  page: number;
  pageSize: number;
}) {
  const queryClient = useQueryClient();
  const connectionQuery = useQuery(googleConnectionOptions("gsc", projectId));
  const reportQuery = useQuery({
    ...reportQueryOptions(projectId, filterInput),
    placeholderData: (previous, query) =>
      query?.queryKey[1] === projectId ? previous : undefined,
  });
  const report = reportQuery.data;
  const connected = report?.connected ? report : undefined;

  // Not connected shows as soon as either check says so, without waiting
  // for the report to fail its way there.
  const reportDisconnected = report
    ? !report.connected
    : reportQuery.isPending && connectionQuery.data?.connected === false;

  const opportunitiesQuery = useQuery({
    ...opportunitiesQueryOptions(projectId, filterInput, positionRange),
    enabled: hasQueries && !reportDisconnected,
  });

  // A mid-session revoke discovered when changing the position band also
  // returns to the reconnect card instead of leaving Opportunities blank.
  const notConnected =
    reportDisconnected ||
    (hasQueries && opportunitiesQuery.data?.connected === false);

  const tableQuery = useQuery({
    ...tableQueryOptions(projectId, dimension, page, pageSize, filterInput),
    // The table checks its own connection. Its current and previous period
    // reads need only the filters, not the overview's four Google requests.
    enabled: !notConnected && tab !== "striking",
    // Hold the current rows while paging or filtering, but not across a tab
    // or project change: Query rows must not render under the Pages header.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === projectId &&
      previousQuery.queryKey[2] === dimension
        ? previous
        : undefined,
  });

  // Warm the Queries tab (first page) as soon as the report connects so the
  // tab opens instantly. Free first-party GSC data.
  useEffect(() => {
    if (!connected || !hasQueries) return;
    void queryClient.prefetchQuery(
      tableQueryOptions(
        projectId,
        "query",
        1,
        SEARCH_PERFORMANCE_DEFAULT_PAGE_SIZE,
        filterInput,
      ),
    );
  }, [connected, hasQueries, projectId, filterInput, queryClient]);

  // A held-over table for another page/filter isn't a result for this request.
  function previewRows() {
    if (connected) return [];
    if (tab === "striking") {
      if (!opportunitiesQuery.data?.connected) return [];
      return opportunitiesQuery.data.rows
        .slice(0, 6)
        .map((row) => ({ name: row.query, value: row.clicks }));
    }
    if (tableQuery.isPlaceholderData || !tableQuery.data?.connected) return [];
    return tableQuery.data.rows
      .slice(0, 6)
      .map((row) => ({ name: row.key, value: row.clicks }));
  }

  return {
    connectionQuery,
    firstRows: previewRows(),
    reportQuery,
    connected,
    notConnected:
      notConnected ||
      (tab !== "striking" && tableQuery.data?.connected === false),
    opportunitiesQuery,
    tableQuery,
  };
}
