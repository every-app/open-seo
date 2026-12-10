import { useMemo, useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { MagnifyingGlassMinusIcon, TargetIcon } from "@phosphor-icons/react";
import {
  DataGrid,
  fmtInt,
  Pager,
  Spinner,
  type GridSort,
} from "@/client/components/optic";
import type { getSearchPerformanceOpportunities } from "@/serverFunctions/searchPerformance";
import {
  isDefaultOpportunityPositionRange,
  SEARCH_PERFORMANCE_PAGE_SIZES,
  type OpportunityPositionRange,
} from "@/types/schemas/search-performance";
import {
  formatPositionBand,
  formatPositionBandProse,
} from "./PositionRangeControl";
import {
  opportunityColumns,
  type OpportunityRow,
} from "./SearchPerformanceColumns";
import type { DetailSelection } from "./searchPerformanceQueries";
import {
  ErrorStrip,
  Footer,
  GhostRows,
  Message,
  nextSort,
  sortRows,
} from "./tableParts";

export type OpportunitiesQuery = UseQueryResult<
  Awaited<ReturnType<typeof getSearchPerformanceOpportunities>>
>;

function opportunityValue(row: OpportunityRow, field: string) {
  if (field === "clicks") return row.clicks;
  if (field === "position") return row.position;
  return row.impressions;
}

/** Queries whose best-ranking page sits in the chosen position band, ready to
 *  save or track. */
export function Opportunities({
  query,
  positionRange,
  onResetPositionRange,
  page,
  pageSize,
  onPage,
  onPageSize,
  filtered,
  onClearFilters,
  selected,
  onSelectedChange,
  current,
  onOpen,
}: {
  query: OpportunitiesQuery;
  positionRange: OpportunityPositionRange;
  onResetPositionRange: () => void;
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  filtered: boolean;
  onClearFilters: () => void;
  selected: Set<string>;
  onSelectedChange: (next: Set<string>) => void;
  current: DetailSelection | null;
  onOpen: (selection: DetailSelection) => void;
}) {
  const [sort, setSort] = useState<GridSort>({
    field: "impressions",
    dir: "desc",
  });
  const columns = useMemo(() => opportunityColumns(), []);
  const data = query.data?.connected ? query.data : null;
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const hasMore = data?.hasMore ?? false;
  const sorted = useMemo(
    () => sortRows(rows, sort, opportunityValue),
    [rows, sort],
  );
  const customRange = !isDefaultOpportunityPositionRange(positionRange);
  const rangeLabel = formatPositionBand(positionRange);

  const error = query.isError ? (
    <ErrorStrip
      error={query.error}
      retrying={query.isFetching}
      onRetry={() => void query.refetch()}
    />
  ) : null;

  if (query.isPending) {
    return (
      <>
        <div className="o-load-line sp-load-line" role="status">
          <Spinner />
          <span>Loading opportunities from Search Console</span>
        </div>
        <GhostRows cols={4} />
      </>
    );
  }
  if (query.data && !query.data.connected) return null;
  if (!data) return <div className="sp-error-only">{error}</div>;

  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const start = (page - 1) * pageSize;
  const pageRows = sorted.slice(start, start + pageSize);

  if (rows.length === 0) {
    return (
      <>
        {error}
        {filtered ? (
          <Message
            icon={MagnifyingGlassMinusIcon}
            title="No opportunities match these filters"
            actions={
              <>
                <button
                  type="button"
                  className="o-btn o-btn-secondary o-sm"
                  onClick={onClearFilters}
                >
                  Clear filters
                </button>
                {customRange ? (
                  <button
                    type="button"
                    className="o-btn o-btn-quiet o-sm"
                    onClick={onResetPositionRange}
                  >
                    Reset position to 5–20
                  </button>
                ) : null}
              </>
            }
          />
        ) : customRange ? (
          <Message
            icon={MagnifyingGlassMinusIcon}
            title={`No opportunities in positions ${rangeLabel}`}
            actions={
              <button
                type="button"
                className="o-btn o-btn-secondary o-sm"
                onClick={onResetPositionRange}
              >
                Reset to 5–20
              </button>
            }
          />
        ) : (
          <Message icon={TargetIcon} title="No opportunities in these dates">
            Opportunities are queries whose best page ranks 5 to 20, where a
            better page could reach the top results. They appear here once
            Search Console reports some.
          </Message>
        )}
      </>
    );
  }
  if (pageRows.length === 0) {
    return (
      <>
        {error}
        <Message
          icon={MagnifyingGlassMinusIcon}
          title="This page is past the end"
          actions={
            <button
              type="button"
              className="o-btn o-btn-secondary o-sm"
              onClick={() => onPage(1)}
            >
              Go to the first page
            </button>
          }
        />
      </>
    );
  }

  const totalLabel = hasMore
    ? `top ${fmtInt(rows.length)}`
    : fmtInt(rows.length);

  return (
    <>
      {error}
      <p className="sp-tab-note">
        Queries where your best page ranks{" "}
        {formatPositionBandProse(positionRange)}.
      </p>
      <DataGrid
        label="Opportunities"
        columns={columns}
        rows={pageRows}
        getRowId={(row) => row.query}
        sort={sort}
        onSort={(field) => {
          setSort((currentSort) => nextSort(currentSort, field));
          onPage(1);
        }}
        selection={{ selected, onChange: onSelectedChange }}
        currentRowId={current?.dimension === "query" ? current.key : null}
        onRowOpen={(row) => onOpen({ dimension: "query", key: row.query })}
      />
      <Footer
        range={
          pageCount > 1
            ? `${fmtInt(start + 1)}–${fmtInt(start + pageRows.length)} of ${totalLabel} opportunities`
            : hasMore
              ? `Top ${fmtInt(rows.length)} opportunities`
              : `${fmtInt(rows.length)} ${rows.length === 1 ? "opportunity" : "opportunities"}`
        }
        pageSize={pageSize}
        onPageSize={onPageSize}
        showSizes={rows.length > SEARCH_PERFORMANCE_PAGE_SIZES[0]}
        pager={<Pager page={page} pageCount={pageCount} onPage={onPage} />}
        busy={query.isFetching && !query.isPending}
      />
    </>
  );
}
