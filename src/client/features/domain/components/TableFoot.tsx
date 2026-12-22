import { useEffect, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { fmtInt, Seg } from "@/client/components/optic";
import { DOMAIN_KEYWORDS_PAGE_SIZES } from "@/types/schemas/domain";

/**
 * Under a server-paged table: which rows these are, rows per page, and
 * previous / next as real links, so a page can open in a new browser tab.
 */
export function TableFoot({
  noun,
  page,
  pageSize,
  totalCount,
  hasNextPage,
  loading,
  onPageChange,
  onPageSizeChange,
}: {
  noun: { one: string; many: string };
  page: number;
  pageSize: number;
  /** Null when the server didn't say; next then follows `hasNextPage`. */
  totalCount: number | null;
  hasNextPage: boolean;
  loading: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  const rawPageCount =
    totalCount != null ? Math.max(1, Math.ceil(totalCount / pageSize)) : null;
  const pageCount =
    rawPageCount != null
      ? hasNextPage
        ? Math.max(page + 1, rawPageCount)
        : Math.min(page, rawPageCount)
      : null;
  const outOfRange = pageCount != null && page > pageCount;
  const current = outOfRange ? pageCount : page;
  const canNext = hasNextPage && (pageCount == null || current < pageCount);

  // A stale link can point past the end. Show the last page instead of nothing.
  useEffect(() => {
    if (outOfRange && !loading) onPageChange(current);
  }, [current, loading, onPageChange, outOfRange]);

  // A new page starts at its first row: bring the table's top back into view
  // when it has scrolled away.
  const goTo = (next: number) => {
    const panel = document.querySelector(".o-area-domain .o-results");
    const scroller = panel?.closest(".o-scroll");
    if (
      panel &&
      scroller &&
      panel.getBoundingClientRect().top < scroller.getBoundingClientRect().top
    )
      panel.scrollIntoView({ block: "start", behavior: "instant" });
    onPageChange(next);
  };

  const start = (current - 1) * pageSize + 1;
  const end =
    totalCount != null
      ? Math.min(current * pageSize, totalCount)
      : current * pageSize;
  const showSizes =
    (totalCount ?? 0) > DOMAIN_KEYWORDS_PAGE_SIZES[0] ||
    pageSize !== DOMAIN_KEYWORDS_PAGE_SIZES[0];
  const showPager = current > 1 || canNext;

  return (
    <footer className="o-res-foot">
      <span className="o-tnum">
        {totalCount == null
          ? `Page ${fmtInt(current)}`
          : pageCount === 1
            ? `${fmtInt(totalCount)} ${totalCount === 1 ? noun.one : noun.many}`
            : `${fmtInt(start)}–${fmtInt(end)} of ${fmtInt(totalCount)} ${noun.many}`}
      </span>
      <div className="o-right">
        {showSizes ? (
          <>
            <span>Rows</span>
            <Seg<number>
              size="sm"
              label="Rows per page"
              value={pageSize}
              onChange={onPageSizeChange}
              options={DOMAIN_KEYWORDS_PAGE_SIZES.map((size) => ({
                value: size,
                label: String(size),
              }))}
            />
          </>
        ) : null}
        {showPager ? (
          <div className="o-pager">
            <PageLink
              page={current - 1}
              disabled={current <= 1 || loading}
              label="Previous page"
              onPageChange={goTo}
            >
              <CaretLeftIcon aria-hidden />
            </PageLink>
            <span className="o-pg">
              {fmtInt(current)}
              {pageCount != null ? ` / ${fmtInt(pageCount)}` : ""}
            </span>
            <PageLink
              page={current + 1}
              disabled={!canNext || loading}
              label="Next page"
              onPageChange={goTo}
            >
              <CaretRightIcon aria-hidden />
            </PageLink>
          </div>
        ) : null}
      </div>
    </footer>
  );
}

function PageLink({
  page,
  disabled,
  label,
  children,
  onPageChange,
}: {
  page: number;
  disabled: boolean;
  label: string;
  children: ReactNode;
  onPageChange: (page: number) => void;
}) {
  return (
    <Link
      from="/p/$projectId/domain"
      to="/p/$projectId/domain"
      search={(prev) => ({ ...prev, page: page === 1 ? undefined : page })}
      aria-label={label}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : undefined}
      className="o-btn o-btn-quiet o-sm o-icon-btn"
      onClick={(event) => {
        if (disabled) {
          event.preventDefault();
          return;
        }
        // Modified clicks open the page in a new tab, as links do.
        if (
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          event.button !== 0
        )
          return;
        event.preventDefault();
        onPageChange(page);
      }}
    >
      {children}
    </Link>
  );
}
