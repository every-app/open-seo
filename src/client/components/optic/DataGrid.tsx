import { useGridRows } from "@/client/components/optic/useGridRows";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowDownIcon,
  CaretLeftIcon,
  CaretRightIcon,
} from "@phosphor-icons/react";
import { cn } from "cn";
import { Checkbox } from "./controls";
import { cssVars } from "./format";

export type GridColumn<T> = {
  id: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** A grid track: "96px", "minmax(200px, 560px)", "minmax(120px, 1fr)". */
  width: string;
  /** Numbers align to the end, with tabular figures. */
  align?: "start" | "end";
  /** Clicking the header calls `onSort(id)`. */
  sortable?: boolean;
  /** Shown as the header's tooltip: what the metric means. */
  help?: string;
  /** Hide the column when the table is narrower than this many px. */
  hideBelow?: number;
  /** The cell while the table loads; a bar sized to the column by default. */
  ghost?: (rowIndex: number) => ReactNode;
};

const GHOST_WIDTHS = [62, 48, 56, 70];

function defaultGhost(align: "start" | "end" | undefined, rowIndex: number) {
  return align === "end" ? (
    <span className="o-ghost" style={{ width: 32, marginLeft: "auto" }} />
  ) : (
    <span
      className="o-ghost"
      style={{ width: `${GHOST_WIDTHS[rowIndex % GHOST_WIDTHS.length]}%` }}
    />
  );
}

export type GridSort = { field: string; dir: "asc" | "desc" };

/**
 * The Optic table: hairline rows, end-aligned numbers, and quiet hover
 * actions. Optional:
 * - `selection`: a checkbox column with shift-click ranges and a page checkbox,
 * - `onRowOpen` + `currentRowId`: clicking a row opens it; the open row is a
 *   flush strip of glass,
 * - `rowActions`: buttons that appear on hover or focus, in their own column;
 *   with `actionsVisible` they always show, for a row whose action is its
 *   point (Restore, Download).
 * - `loading`: ghost rows under the real header, in the real tracks, so the
 *   skeleton is the table and nothing moves when the rows land.
 * - `scrollX`: every column shows (`hideBelow` is ignored) and the table
 *   scrolls sideways when they don't fit, with the first column pinned. Give
 *   each column a fixed minimum width ("96px", "minmax(160px, 2fr)"). Not
 *   styled yet for `selection` or `currentRowId`.
 * Arrow keys (or j/k) move between rows, Space selects, Enter opens.
 */
export function DataGrid<T>({
  label,
  columns,
  rows,
  getRowId,
  sort,
  onSort,
  selection,
  currentRowId,
  onRowOpen,
  rowActions,
  actionsWidth = "80px",
  actionsVisible = false,
  isChildRow,
  loading = false,
  scrollX = false,
  virtualize = false,
}: {
  label: string;
  columns: GridColumn<T>[];
  rows: T[];
  getRowId: (row: T) => string;
  sort?: GridSort;
  onSort?: (field: string) => void;
  selection?: {
    selected: Set<string>;
    onChange: (next: Set<string>) => void;
  };
  currentRowId?: string | null;
  onRowOpen?: (row: T) => void;
  rowActions?: (row: T) => ReactNode;
  actionsWidth?: string;
  actionsVisible?: boolean;
  /** Indented rows that belong to the row above them. */
  isChildRow?: (row: T) => boolean;
  /** Ghost rows instead of `rows`: true for 4, or how many. */
  loading?: boolean | number;
  /** Scroll sideways instead of hiding columns; the first column stays put. */
  scrollX?: boolean;
  /** Fixed-height rows in a PageFrame. */
  virtualize?: boolean;
}) {
  const boxRef = useRef<HTMLDivElement>(null);

  const anchor = useRef<string | null>(null);
  const [width, setWidth] = useState(1200);
  const {
    bodyRef,
    focusIndex,
    setFocusIndex,
    onFocus,
    navigateRows,
    renderRows,
  } = useGridRows(rows, virtualize && loading === false);
  const [scrolled, setScrolled] = useState(false);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    // Measure before the first paint, so a phone never paints desktop
    // columns and then reflows; the observer handles later resizes.
    setWidth(el.getBoundingClientRect().width);
    const resize = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    resize.observe(el);
    return () => resize.disconnect();
  }, []);

  const visible = scrollX
    ? columns
    : columns.filter(
        (column) => !column.hideBelow || width >= column.hideBelow,
      );
  const pin = (index: number) => (scrollX && index === 0 ? "o-pin" : undefined);
  const tracks = [
    selection ? "36px" : null,
    ...visible.map((column) => column.width),
    rowActions ? actionsWidth : null,
  ]
    .filter(Boolean)
    .join(" ");

  const ids = rows.map(getRowId);
  const selectedHere = selection
    ? ids.filter((id) => selection.selected.has(id)).length
    : 0;
  const allHere = selectedHere > 0 && selectedHere === ids.length;

  const toggle = (id: string, checked: boolean, shift: boolean) => {
    if (!selection) return;
    const next = new Set(selection.selected);
    const from = anchor.current ? ids.indexOf(anchor.current) : -1;
    const to = ids.indexOf(id);
    if (shift && from >= 0 && to >= 0) {
      const [a, b] = from < to ? [from, to] : [to, from];
      for (const key of ids.slice(a, b + 1)) {
        if (checked) next.add(key);
        else next.delete(key);
      }
    } else if (checked) next.add(id);
    else next.delete(id);
    anchor.current = id;
    selection.onChange(next);
  };

  return (
    <div
      ref={boxRef}
      className={cn("o-tbl", loading !== false && "o-skeleton")}
      role="table"
      aria-label={label}
      aria-rowcount={loading === false ? rows.length + 1 : undefined}
      aria-busy={loading !== false || undefined}
      data-actions={actionsVisible ? "always" : undefined}
      data-scroll-x={scrollX ? "" : undefined}
      data-scrolled={scrolled ? "" : undefined}
      onScroll={
        scrollX
          ? (event) => setScrolled(event.currentTarget.scrollLeft > 0)
          : undefined
      }
      style={cssVars({ "--cols": tracks })}
    >
      <div className="o-thead" role="row">
        {selection ? (
          <span className="o-cell o-cb" role="columnheader">
            {loading !== false ? (
              <span className="o-ghost" style={{ width: 16, height: 16 }} />
            ) : (
              <Checkbox
                label={allHere ? "Clear selection" : "Select all rows"}
                checked={allHere}
                indeterminate={selectedHere > 0 && !allHere}
                onChange={() => {
                  const next = new Set(selection.selected);
                  for (const id of ids) {
                    if (allHere) next.delete(id);
                    else next.add(id);
                  }
                  selection.onChange(next);
                }}
              />
            )}
          </span>
        ) : null}
        {visible.map((column, index) => {
          const end = column.align === "end";
          if (loading !== false || !column.sortable || !onSort) {
            return (
              <span key={column.id} className={pin(index)} role="columnheader">
                <span
                  className={cn("o-th o-static", end && "o-num")}
                  title={column.help}
                >
                  {column.header}
                </span>
              </span>
            );
          }
          const sorted = sort?.field === column.id;
          return (
            <span key={column.id} className={pin(index)} role="columnheader">
              <button
                type="button"
                className={cn("o-th", end && "o-num")}
                aria-sort={
                  sorted
                    ? sort.dir === "asc"
                      ? "ascending"
                      : "descending"
                    : undefined
                }
                title={column.help}
                onClick={() => onSort(column.id)}
              >
                {end ? <ArrowDownIcon aria-hidden /> : null}
                {column.header}
                {end ? null : <ArrowDownIcon aria-hidden />}
              </button>
            </span>
          );
        })}
        {rowActions ? (
          <span role="columnheader">
            <span className="o-sr">Actions</span>
          </span>
        ) : null}
      </div>
      <div
        ref={bodyRef}
        className="o-tbody"
        role="rowgroup"
        onFocus={onFocus}
        onKeyDown={(event) => {
          if (
            event.target instanceof HTMLButtonElement ||
            event.target instanceof HTMLInputElement
          )
            return;
          const row = rows[focusIndex];
          if (event.key === " " && row && selection) {
            event.preventDefault();
            const id = getRowId(row);
            toggle(id, !selection.selected.has(id), event.shiftKey);
          } else if (event.key === "Enter" && row && onRowOpen) {
            event.preventDefault();
            onRowOpen(row);
          } else navigateRows(event);
        }}
      >
        {loading !== false
          ? Array.from(
              { length: loading === true ? 4 : loading },
              (_, index) => (
                <div
                  key={index}
                  className="o-row o-row-static"
                  role="row"
                  aria-hidden
                >
                  {selection ? (
                    <span className="o-cell o-cb">
                      <span
                        className="o-ghost"
                        style={{ width: 16, height: 16 }}
                      />
                    </span>
                  ) : null}
                  {visible.map((column, columnIndex) => (
                    <span
                      key={column.id}
                      className={cn(
                        "o-cell",
                        column.align === "end" && "o-num",
                        pin(columnIndex),
                      )}
                    >
                      {column.ghost
                        ? column.ghost(index)
                        : defaultGhost(column.align, index)}
                    </span>
                  ))}
                  {rowActions ? <span className="o-cell o-act" /> : null}
                </div>
              ),
            )
          : null}
        {loading !== false
          ? null
          : renderRows((row, index) => {
              const id = getRowId(row);
              const checked = selection?.selected.has(id) ?? false;
              const current = currentRowId === id;
              const child = isChildRow?.(row) ?? false;
              return (
                <div
                  key={`row-${id}`}
                  className={cn("o-row", !onRowOpen && "o-row-static")}
                  role="row"
                  tabIndex={index === focusIndex ? 0 : -1}
                  data-row-index={index}
                  aria-rowindex={index + 2}
                  data-child={child ? "" : undefined}
                  aria-current={current ? "true" : undefined}
                  aria-selected={selection ? checked : undefined}
                  data-checked={checked ? "" : undefined}
                  onClick={(event) => {
                    if (event.shiftKey && selection) {
                      toggle(id, !checked, true);
                      return;
                    }
                    setFocusIndex(index);
                    onRowOpen?.(row);
                  }}
                >
                  {onRowOpen ? <i className="o-row-lens" aria-hidden /> : null}
                  {selection ? (
                    <span className="o-cell o-cb" role="cell">
                      <Checkbox
                        label="Select row"
                        checked={checked}
                        onChange={(next, event) =>
                          toggle(id, next, event.shiftKey)
                        }
                      />
                    </span>
                  ) : null}
                  {visible.map((column, columnIndex) => (
                    <span
                      key={column.id}
                      className={cn(
                        "o-cell",
                        column.align === "end" && "o-num",
                        pin(columnIndex),
                      )}
                      role="cell"
                    >
                      {column.cell(row)}
                    </span>
                  ))}
                  {rowActions ? (
                    <span
                      className="o-cell o-act"
                      role="cell"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {rowActions(row)}
                    </span>
                  ) : null}
                </div>
              );
            })}
      </div>
    </div>
  );
}

/** Previous / next with "2 / 5" between them, for a table footer. */
export function Pager({
  page,
  pageCount,
  onPage,
}: {
  /** 1-based. */
  page: number;
  pageCount: number;
  onPage: (page: number) => void;
}) {
  if (pageCount <= 1) return null;
  return (
    <div className="o-pager">
      <button
        type="button"
        className="o-btn o-btn-quiet o-sm o-icon-btn"
        aria-label="Previous page"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        <CaretLeftIcon aria-hidden />
      </button>
      <span className="o-pg">
        {page} / {pageCount}
      </span>
      <button
        type="button"
        className="o-btn o-btn-quiet o-sm o-icon-btn"
        aria-label="Next page"
        disabled={page >= pageCount}
        onClick={() => onPage(page + 1)}
      >
        <CaretRightIcon aria-hidden />
      </button>
    </div>
  );
}
