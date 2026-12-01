import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  MagnifyingGlassIcon,
  MagnifyingGlassMinusIcon,
  XIcon,
} from "@phosphor-icons/react";
import { sort as sortRows } from "remeda";
import {
  cssVars,
  DataGrid,
  fmtInt,
  Pager,
  type GridColumn,
  type GridSort,
} from "@/client/components/optic";
import { Ghost } from "./parts";
import {
  FilterControls,
  isActive,
  matches,
  summary,
  without,
  type TableFilter,
  type Values,
} from "./TableFilters";

export type { TableFilter } from "./TableFilters";

const PAGE_SIZE = 25;

export type TableColumn<T> = GridColumn<T> & {
  /** What the column sorts by; columns without one don't sort. */
  sortValue?: (row: T) => string | number | null;
};

/**
 * One of the dashboard's full lists: the view switch and filters in the head,
 * a sortable table of 25 rows a page, and the count and pages in the foot.
 * Filters edit a draft; the table changes when the sheet closes.
 */
export function SiteTable<T>({
  label,
  noun,
  views,
  description,
  actions,
  rows,
  columns,
  getRowId,
  filters,
  initialSort,
  resetKey,
  isLoading,
  error,
  empty,
}: {
  label: string;
  noun: { one: string; many: string };
  /** The switch between this list's sources. */
  views: ReactNode;
  description: ReactNode;
  actions?: ReactNode;
  rows: T[];
  columns: TableColumn<T>[];
  getRowId: (row: T) => string;
  filters: TableFilter<T>[];
  initialSort: GridSort;
  /** Changing it restores the initial sort, filters and page (a view switch). */
  resetKey: string;
  isLoading: boolean;
  error: ReactNode;
  empty: { title: string; description?: string };
}) {
  const [sort, setSort] = useState(initialSort);
  const [values, setValues] = useState<Values>({});
  const [page, setPage] = useState(1);
  useEffect(() => {
    setSort(initialSort);
    setValues({});
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the view changes
  }, [resetKey]);

  const filtered = useMemo(
    () => rows.filter((row) => matches(row, filters, values)),
    [rows, filters, values],
  );
  const sorted = useMemo(() => {
    const column = columns.find((item) => item.id === sort.field);
    if (!column?.sortValue) return filtered;
    const get = column.sortValue;
    const direction = sort.dir === "asc" ? 1 : -1;
    return sortRows(filtered, (a, b) => {
      const x = get(a);
      const y = get(b);
      // Missing values sink to the bottom either way.
      if (x == null || x === "") return y == null || y === "" ? 0 : 1;
      if (y == null || y === "") return -1;
      return (
        (typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x).localeCompare(String(y))) * direction
      );
    });
  }, [filtered, columns, sort]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const pageRows = sorted.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const active = filters.filter((filter) => isActive(filter, values));
  const plural = (count: number) => (count === 1 ? noun.one : noun.many);

  const onSort = (field: string) => {
    setPage(1);
    setSort((previous) => {
      if (previous.field === field)
        return { field, dir: previous.dir === "asc" ? "desc" : "asc" };
      const column = columns.find((item) => item.id === field);
      return { field, dir: column?.align === "end" ? "desc" : "asc" };
    });
  };

  return (
    <section
      className="o-panel o-results o-thick o-cast o-dash-table"
      aria-label={label}
    >
      <header className="o-res-head">
        {views}
        {!isLoading && !error && rows.length > 0 ? (
          <span className="o-count o-tnum">
            {active.length
              ? `${fmtInt(filtered.length)} of ${fmtInt(rows.length)}`
              : fmtInt(rows.length)}
          </span>
        ) : null}
        <div className="o-filters">
          {active.map((filter) => (
            <span key={filter.id} className="o-chip">
              <span className="o-dash-chip-t">
                <span className="o-k">{filter.label}</span>
                <span className="max-w-56 truncate">
                  {summary(filter, values)}
                </span>
              </span>
              <button
                type="button"
                className="o-x"
                aria-label={`Remove ${filter.label.toLowerCase()} filter`}
                onClick={() => {
                  setValues(without(filter, values));
                  setPage(1);
                }}
              >
                <XIcon aria-hidden />
              </button>
            </span>
          ))}
          <FilterControls
            rows={rows}
            filters={filters}
            values={values}
            noun={noun}
            disabled={isLoading || Boolean(error) || rows.length === 0}
            onApply={(next) => {
              setValues(next);
              setPage(1);
            }}
          />
        </div>
        <span className="o-grow" />
        {actions}
      </header>
      <p className="o-dash-desc">{description}</p>
      {isLoading ? (
        <TableGhost columns={columns.length} />
      ) : error ? (
        error
      ) : rows.length === 0 ? (
        <div className="o-msg o-msg-divider">
          <span className="o-ic">
            <MagnifyingGlassIcon aria-hidden />
          </span>
          <h3>{empty.title}</h3>
          {empty.description ? <p>{empty.description}</p> : null}
        </div>
      ) : sorted.length === 0 ? (
        <div className="o-msg o-msg-divider">
          <span className="o-ic">
            <MagnifyingGlassMinusIcon aria-hidden />
          </span>
          <h3>No {noun.many} match these filters</h3>
          <p>Try a wider range, or fewer filters.</p>
          <div className="o-actions">
            {active.map((filter) => (
              <button
                key={filter.id}
                type="button"
                className="o-btn o-btn-secondary o-sm"
                onClick={() => setValues(without(filter, values))}
              >
                Remove {filter.label.toLowerCase()} {summary(filter, values)}
              </button>
            ))}
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm"
              onClick={() => setValues({})}
            >
              Clear all filters
            </button>
          </div>
        </div>
      ) : (
        <>
          <DataGrid
            label={label}
            columns={columns.map((column) => ({
              ...column,
              sortable: Boolean(column.sortValue),
            }))}
            rows={pageRows}
            getRowId={getRowId}
            sort={sort}
            onSort={onSort}
          />
          <footer className="o-res-foot">
            <span className="o-tnum">
              {pageCount > 1
                ? `${fmtInt((current - 1) * PAGE_SIZE + 1)}–${fmtInt(Math.min(current * PAGE_SIZE, sorted.length))} of ${fmtInt(sorted.length)} ${plural(sorted.length)}`
                : `${fmtInt(sorted.length)} ${plural(sorted.length)}`}
            </span>
            <Pager page={current} pageCount={pageCount} onPage={setPage} />
          </footer>
        </>
      )}
    </section>
  );
}

const GHOST = [62, 48, 70, 40, 56, 66, 44, 58];

function TableGhost({ columns }: { columns: number }) {
  return (
    <div
      className="o-tbl o-skeleton"
      aria-busy
      style={cssVars({
        "--cols": `minmax(0, 2fr) repeat(${columns - 1}, minmax(0, 1fr))`,
      })}
    >
      {GHOST.map((width, index) => (
        <div key={index} className="o-row">
          <span className="o-cell">
            <Ghost width={`${width}%`} />
          </span>
          {Array.from({ length: columns - 1 }, (_, cell) => (
            <span key={cell} className="o-cell">
              <Ghost
                width={40 + ((index + cell) % 3) * 12}
                className="o-dash-ghost-num"
              />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
