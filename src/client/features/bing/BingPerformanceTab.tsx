import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { MagnifyingGlassMinusIcon } from "@phosphor-icons/react";
import { FilterBox, GridFoot } from "@/client/components/GridParts";
import {
  Btn,
  DataGrid,
  SectionMessage,
  type GridColumn,
} from "@/client/components/optic";
import { QueryError } from "@/client/components/QueryState";
import {
  BingDrilldownSheet,
  type BingDrilldownTarget,
} from "@/client/features/bing/BingDrilldownSheet";
import {
  bingErrorMessage,
  bingTableOptions,
  formatBingPosition,
  type BingDates,
  type BingTableInput,
} from "@/client/features/bing/bingQueries";
import {
  formatCount,
  formatCtr,
} from "@/client/features/search-performance/SearchPerformanceColumns";
import { GhostRows } from "@/client/features/settings/optic/layout";
import type { getBingTable } from "@/serverFunctions/bing";
import {
  BING_DEFAULT_PAGE_SIZE,
  BING_PAGE_SIZES,
  BING_STATS_SORTS,
  type BingInsightsSearch,
} from "@/types/schemas/bing";

type BingSort = (typeof BING_STATS_SORTS)[number];
type BingPerformanceRow = Extract<
  Awaited<ReturnType<typeof getBingTable>>,
  { connected: true }
>["rows"][number];

const MAX_SEARCH_LENGTH = 200;

function number(
  id: BingSort,
  header: string,
  cell: (row: BingPerformanceRow) => string,
): GridColumn<BingPerformanceRow> {
  return { id, header, cell, width: "104px", align: "end", sortable: true };
}

const METRIC_COLUMNS = [
  number("clicks", "Clicks", (row) => formatCount(row.clicks)),
  number("impressions", "Impressions", (row) => formatCount(row.impressions)),
  number("ctr", "CTR", (row) => formatCtr(row.ctr)),
  number("position", "Position", (row) =>
    formatBingPosition(row.avgImpressionPosition),
  ),
];

function isSort(value: string): value is BingSort {
  return BING_STATS_SORTS.some((sort) => sort === value);
}

/**
 * Queries, pages or striking-distance queries over the stored history for the
 * page's range. A row opens the live drill-down from Bing.
 */
export function BingPerformanceTab({
  projectId,
  tab,
  dates,
  search,
  onSearchChange,
}: {
  projectId: string;
  tab: "queries" | "pages" | "striking";
  dates: BingDates;
  search: BingInsightsSearch;
  onSearchChange: (update: Partial<BingInsightsSearch>) => void;
}) {
  const [drilldown, setDrilldown] = useState<BingDrilldownTarget | null>(null);
  const dimension = tab === "pages" ? "page" : "query";
  const sort = search.sort ?? "clicks";
  const page = search.page ?? 1;
  const pageSize = search.size ?? BING_DEFAULT_PAGE_SIZE;
  const input: BingTableInput = {
    ...dates,
    dimension,
    // The server takes at most 200 characters; a longer `q` can come from
    // the URL.
    search: search.q?.trim().slice(0, MAX_SEARCH_LENGTH) || undefined,
    ...(tab === "striking" ? { minPosition: 5, maxPosition: 20 } : {}),
    sort,
    page,
    pageSize,
  };
  const tableQuery = useQuery({
    ...bingTableOptions(projectId, input),
    // Hold rows while paging, sorting or filtering. The page remounts this
    // tab per tab, so rows never carry over to another tab's columns.
    placeholderData: keepPreviousData,
  });
  const result = tableQuery.data;
  const rows = result?.connected ? result.rows : [];

  const columns: GridColumn<BingPerformanceRow>[] = [
    {
      id: "key",
      header: dimension === "page" ? "Page" : "Query",
      width: "minmax(200px, 1fr)",
      cell: (row) => <span title={row.key}>{row.key}</span>,
    },
    ...METRIC_COLUMNS,
  ];
  const noun = dimension === "page" ? "pages" : "queries";
  const clearFilter = () => onSearchChange({ q: undefined, page: undefined });

  return (
    <>
      <div className="fk-tools">
        <FilterBox
          key={search.q ?? ""}
          initial={search.q ?? ""}
          placeholder={
            dimension === "page" ? "Filter pages…" : "Filter queries…"
          }
          onSubmit={(q) =>
            onSearchChange({ q: q || undefined, page: undefined })
          }
        />
        {tab === "striking" ? (
          <span>
            Queries whose average Bing position is 5 to 20: close to the top
            results, where a better page can move them up.
          </span>
        ) : null}
      </div>
      {tableQuery.isError ? (
        <div className="fk-pad">
          <QueryError
            cause={tableQuery.error}
            fallback={bingErrorMessage(
              tableQuery.error,
              "Couldn't load Bing data.",
            )}
            onRetry={() => void tableQuery.refetch()}
            isRetrying={tableQuery.isFetching}
          />
        </div>
      ) : null}
      {tableQuery.isPending ? (
        <div className="fk-wait">
          <GhostRows rows={6} label={`Loading ${noun}`} />
        </div>
      ) : rows.length > 0 ? (
        <DataGrid
          label={dimension === "page" ? "Pages" : "Queries"}
          columns={columns}
          rows={rows}
          getRowId={(row) => row.key}
          // The server sorts: position best first, everything else biggest
          // first.
          sort={{ field: sort, dir: sort === "position" ? "asc" : "desc" }}
          onSort={(field) => {
            if (isSort(field) && field !== sort) {
              onSearchChange({ sort: field, page: undefined });
            }
          }}
          onRowOpen={(row) =>
            setDrilldown(
              dimension === "page" ? { page: row.key } : { query: row.key },
            )
          }
        />
      ) : tableQuery.isError ? null : search.q ? (
        <SectionMessage
          divider
          icon={MagnifyingGlassMinusIcon}
          title={`No ${noun} match this filter`}
          actions={
            <Btn size="sm" onClick={clearFilter}>
              Clear filter
            </Btn>
          }
        />
      ) : (
        <SectionMessage
          divider
          icon={MagnifyingGlassMinusIcon}
          title={
            tab === "striking"
              ? "No striking-distance queries"
              : `No ${noun} in this range`
          }
        >
          Bing reports queries and pages in weekly buckets, a few days behind.
          Try a longer range.
        </SectionMessage>
      )}
      {result?.connected && result.totalCount > 0 ? (
        <GridFoot
          page={page}
          pageSize={pageSize}
          pageSizes={BING_PAGE_SIZES}
          totalCount={result.totalCount}
          busy={tableQuery.isFetching}
          onPage={(next) => onSearchChange({ page: next })}
          onPageSize={(size) => onSearchChange({ size, page: undefined })}
        />
      ) : null}
      <BingDrilldownSheet
        projectId={projectId}
        target={drilldown}
        dates={dates}
        onClose={() => setDrilldown(null)}
      />
    </>
  );
}
