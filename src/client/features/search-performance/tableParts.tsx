import type { ReactNode } from "react";
import { sort } from "remeda";
import {
  WarningIcon,
  CaretLeftIcon,
  CaretRightIcon,
  ArrowClockwiseIcon,
  type MagnifyingGlassMinusIcon,
} from "@phosphor-icons/react";
import {
  cssVars,
  fmtInt,
  Seg,
  Spinner,
  type GridSort,
} from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { SEARCH_PERFORMANCE_PAGE_SIZES } from "@/types/schemas/search-performance";

/* Pieces the Opportunities, Queries and Pages tables share. */

export function sortRows<T>(
  rows: T[],
  order: GridSort,
  value: (row: T, field: string) => number | null,
) {
  const sign = order.dir === "asc" ? 1 : -1;
  return sort(rows, (a, b) => {
    const x = value(a, order.field);
    const y = value(b, order.field);
    // Unknown values sort last either way.
    if (x === null) return y === null ? 0 : 1;
    if (y === null) return -1;
    return (x - y) * sign;
  });
}

/** Position ranks best first; everything else, biggest first. */
export function nextSort(current: GridSort, field: string): GridSort {
  if (current.field === field)
    return { field, dir: current.dir === "asc" ? "desc" : "asc" };
  return { field, dir: field === "position" ? "asc" : "desc" };
}

/** Previous and next, for a table whose total isn't known until its last page. */
export function OpenPager({
  page,
  hasNext,
  onPage,
}: {
  page: number;
  hasNext: boolean;
  onPage: (page: number) => void;
}) {
  if (page <= 1 && !hasNext) return null;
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
      <span className="o-pg">Page {fmtInt(page)}</span>
      <button
        type="button"
        className="o-btn o-btn-quiet o-sm o-icon-btn"
        aria-label="Next page"
        disabled={!hasNext}
        onClick={() => onPage(page + 1)}
      >
        <CaretRightIcon aria-hidden />
      </button>
    </div>
  );
}

export function Footer({
  range,
  pageSize,
  onPageSize,
  showSizes,
  pager,
  busy,
}: {
  range: ReactNode;
  pageSize: number;
  onPageSize: (size: number) => void;
  showSizes: boolean;
  pager: ReactNode;
  busy: boolean;
}) {
  return (
    <footer className="o-res-foot">
      <span className="o-tnum sp-foot-range">
        {range}
        {busy ? <Spinner size="xs" label="Loading" /> : null}
      </span>
      <div className="o-right">
        {showSizes ? (
          <>
            <span>Rows</span>
            <Seg
              size="sm"
              label="Rows per page"
              value={pageSize}
              onChange={onPageSize}
              options={SEARCH_PERFORMANCE_PAGE_SIZES.map((size) => ({
                value: size,
                label: String(size),
              }))}
            />
          </>
        ) : null}
        {pager}
      </div>
    </footer>
  );
}

export function Message({
  icon: Icon,
  title,
  children,
  actions,
}: {
  icon: typeof MagnifyingGlassMinusIcon;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="o-msg o-msg-divider">
      <span className="o-ic">
        <Icon aria-hidden />
      </span>
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {actions ? <div className="o-actions">{actions}</div> : null}
    </div>
  );
}

export function ErrorStrip({
  error,
  retrying,
  onRetry,
}: {
  error: unknown;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="o-error-strip" role="alert">
      <WarningIcon aria-hidden />
      <span>
        {getStandardErrorMessage(error, "Couldn't load Search Console data.")}
      </span>
      <button
        type="button"
        className="o-btn o-btn-secondary o-sm"
        disabled={retrying}
        onClick={onRetry}
      >
        {retrying ? <Spinner size="xs" /> : <ArrowClockwiseIcon aria-hidden />}
        Try again
      </button>
    </div>
  );
}

const GHOSTS = [58, 44, 66, 38, 52, 62, 46, 56, 42, 60];

export function GhostRows({ cols }: { cols: number }) {
  return (
    <div
      className="o-tbl o-skeleton sp-ghost-tbl"
      aria-hidden
      style={cssVars({ "--cols": `minmax(0, 1fr) repeat(${cols}, 96px)` })}
    >
      {GHOSTS.map((width, index) => (
        <div key={index} className="o-row">
          <span className="o-cell">
            <span className="o-ghost" style={{ width: `${width}%` }} />
          </span>
          {Array.from({ length: cols }, (_, col) => (
            <span key={col} className="o-cell">
              <span
                className="o-ghost"
                style={{
                  width: 40 + ((index + col) % 3) * 8,
                  marginLeft: "auto",
                }}
              />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
