import { useMemo, useState } from "react";
import { MagnifyingGlassMinusIcon, TargetIcon } from "@phosphor-icons/react";
import {
  DataGrid,
  fmtInt,
  Pager,
  type GridSort,
} from "@/client/components/optic";
import { SEARCH_PERFORMANCE_PAGE_SIZES } from "@/types/schemas/search-performance";
import {
  opportunityColumns,
  type OpportunityRow,
} from "./SearchPerformanceColumns";
import type { DetailSelection } from "./searchPerformanceQueries";
import { Footer, Message, nextSort, sortRows } from "./tableParts";

function opportunityValue(row: OpportunityRow, field: string) {
  if (field === "clicks") return row.clicks;
  if (field === "position") return row.position;
  return row.impressions;
}

/** Queries one push from the top results, ready to save or track. */
export function Opportunities({
  rows,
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
  rows: OpportunityRow[];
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
  const sorted = useMemo(
    () => sortRows(rows, sort, opportunityValue),
    [rows, sort],
  );
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const start = (page - 1) * pageSize;
  const pageRows = sorted.slice(start, start + pageSize);

  if (rows.length === 0) {
    return filtered ? (
      <Message
        icon={MagnifyingGlassMinusIcon}
        title="No opportunities match these filters"
        actions={
          <button
            type="button"
            className="o-btn o-btn-secondary o-sm"
            onClick={onClearFilters}
          >
            Clear filters
          </button>
        }
      />
    ) : (
      <Message icon={TargetIcon} title="No opportunities in these dates">
        Opportunities are queries whose best page ranks 5 to 20, where a better
        page could reach the top results. They appear here once Search Console
        reports some.
      </Message>
    );
  }
  if (pageRows.length === 0) {
    return (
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
    );
  }

  return (
    <>
      <p className="sp-tab-note">Queries where your best page ranks 5 to 20.</p>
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
            ? `${fmtInt(start + 1)}–${fmtInt(start + pageRows.length)} of ${fmtInt(rows.length)} opportunities`
            : `${fmtInt(rows.length)} ${rows.length === 1 ? "opportunity" : "opportunities"}`
        }
        pageSize={pageSize}
        onPageSize={onPageSize}
        showSizes={rows.length > SEARCH_PERFORMANCE_PAGE_SIZES[0]}
        pager={<Pager page={page} pageCount={pageCount} onPage={onPage} />}
        busy={false}
      />
    </>
  );
}
