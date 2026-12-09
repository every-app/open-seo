import { useEffect, useState } from "react";
import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { fmtInt, Pager, Seg, Spinner } from "@/client/components/optic";

/* Pieces the fork's tables share, around an Optic `DataGrid`. */

/**
 * A table's footer: "26–50 of 340", rows per page, and previous / next.
 * A page past the end (rows removed, a stale URL) moves to the last page.
 */
export function GridFoot<TSize extends number>({
  page,
  pageSize,
  pageSizes,
  totalCount,
  busy = false,
  onPage,
  onPageSize,
}: {
  /** 1-based. */
  page: number;
  pageSize: number;
  /** Omit for a fixed page size. */
  pageSizes?: readonly TSize[];
  totalCount: number;
  /** A refetch is running with rows on screen. */
  busy?: boolean;
  onPage: (page: number) => void;
  onPageSize?: (size: TSize) => void;
}) {
  const pageCount = Math.max(1, Math.ceil(totalCount / pageSize));
  const current = Math.min(page, pageCount);
  const outOfRange = page > pageCount;
  useEffect(() => {
    if (outOfRange && !busy) onPage(current);
  }, [outOfRange, busy, current, onPage]);

  const start = totalCount === 0 ? 0 : (current - 1) * pageSize + 1;
  const end = Math.min(current * pageSize, totalCount);
  const size = pageSizes?.find((option) => option === pageSize);
  return (
    <footer className="o-res-foot">
      <span className="o-tnum fk-foot-range">
        {totalCount > pageSize
          ? `${fmtInt(start)}–${fmtInt(end)} of ${fmtInt(totalCount)}`
          : `${fmtInt(totalCount)} ${totalCount === 1 ? "row" : "rows"}`}
        {busy ? <Spinner size="xs" label="Loading" /> : null}
      </span>
      <div className="o-right">
        {pageSizes && onPageSize && size !== undefined ? (
          <>
            <span>Rows</span>
            <Seg
              size="sm"
              label="Rows per page"
              value={size}
              onChange={onPageSize}
              options={pageSizes.map((option) => ({
                value: option,
                label: String(option),
              }))}
            />
          </>
        ) : null}
        <Pager page={current} pageCount={pageCount} onPage={onPage} />
      </div>
    </footer>
  );
}

const MAX_FILTER_LENGTH = 200;

/** A filter box over a table. It applies on submit or blur, not per key. */
export function FilterBox({
  initial,
  placeholder,
  onSubmit,
}: {
  initial: string;
  placeholder: string;
  onSubmit: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <form
      role="search"
      className="fk-filter"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(value.trim());
      }}
    >
      <MagnifyingGlassIcon aria-hidden />
      <input
        type="search"
        className="o-input"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        maxLength={MAX_FILTER_LENGTH}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => {
          if (value.trim() !== initial) onSubmit(value.trim());
        }}
      />
    </form>
  );
}
