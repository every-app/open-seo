import type { ReactNode } from "react";
import { WarningIcon, MagnifyingGlassMinusIcon } from "@phosphor-icons/react";
import { getErrorCode } from "@/client/lib/error-messages";
import { PaidSearchActions } from "@/client/features/billing/PaidSearchActions";
import { fmtInt, Pager, Seg, Spinner } from "@/client/components/optic";
import {
  BACKLINKS_PAGE_SIZES,
  DEFAULT_BACKLINKS_SPAM_THRESHOLD,
  type BacklinksTab,
} from "@/types/schemas/backlinks";
import { plural } from "./shared";

export type ResultsStatus = {
  /** No rows for this view yet: the first load of a view. */
  loading: boolean;
  /** Rows on screen are from the previous sort, page or filters. */
  refreshing: boolean;
  /** Rows for the current request, or the last good ones after a failed refetch. */
  hasRows: boolean;
  errorMessage: string | null;
  error: unknown;
  /** Over the filter-condition budget: the request never ran. */
  budgetError: string | null;
  onRetry?: () => void;
  retrying: boolean;
};

const openFilters = () =>
  document.querySelector<HTMLButtonElement>("[data-filter-trigger]")?.click();

/**
 * What the results panel shows under its head: the table, or the message that
 * takes its place (loading, error, empty, over the filter budget).
 */
export function ResultsBody({
  tab,
  status,
  filtered,
  spamHidden,
  spamText = `Links with a spam score of ${DEFAULT_BACKLINKS_SPAM_THRESHOLD} or more are hidden.`,
  onShowSpam,
  noun,
  isEmpty,
  hasMore = false,
  onClearFilters,
  children,
}: {
  tab: BacklinksTab;
  status: ResultsStatus;
  filtered: boolean;
  /** Links only: likely spam is hidden, so an empty list may not be the whole story. */
  spamHidden: boolean;
  /** What counts as likely spam, for the message when it hides every row. */
  spamText?: string;
  onShowSpam: () => void;
  noun: { one: string; many: string };
  isEmpty: boolean;
  hasMore?: boolean;
  onClearFilters: () => void;
  children: ReactNode;
}) {
  if (status.budgetError) {
    return (
      <Message
        tone="warn"
        title="Too many filters for one request"
        text={status.budgetError}
        actions={
          <button
            type="button"
            className="o-btn o-btn-secondary o-sm"
            onClick={openFilters}
          >
            Edit filters
          </button>
        }
      />
    );
  }
  if (status.loading) {
    return (
      <>
        <span role="status" className="o-sr">
          Loading {noun.many}
        </span>
        {children}
      </>
    );
  }
  const outOfCredits = getErrorCode(status.error) === "INSUFFICIENT_CREDITS";
  const actions = (
    <PaidSearchActions
      outOfCredits={outOfCredits}
      onRetry={status.onRetry}
      retrying={status.retrying}
    />
  );

  if (status.errorMessage && !status.hasRows) {
    return (
      <Message
        tone={outOfCredits ? "warn" : "bad"}
        title={
          outOfCredits
            ? "You're out of credits"
            : `Couldn't load the ${noun.many}`
        }
        text={status.errorMessage}
        actions={actions}
      />
    );
  }
  if (isEmpty && !status.errorMessage) {
    const rows = hasMore ? `loaded ${noun.many}` : noun.many;
    return filtered ? (
      <Message
        icon={MagnifyingGlassMinusIcon}
        title={`No ${rows} match these filters`}
        text={
          hasMore
            ? "Load more results or adjust your filters."
            : "Try a wider range or fewer words."
        }
        actions={
          <>
            <button
              type="button"
              className="o-btn o-btn-secondary o-sm"
              onClick={openFilters}
            >
              Edit filters
            </button>
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm"
              onClick={onClearFilters}
            >
              Clear all filters
            </button>
          </>
        }
      />
    ) : spamHidden ? (
      <Message
        icon={MagnifyingGlassMinusIcon}
        title={`No ${rows} without likely spam`}
        text={
          hasMore
            ? `${spamText} Load more results or show likely spam.`
            : spamText
        }
        actions={
          <button
            type="button"
            className="o-btn o-btn-secondary o-sm"
            onClick={onShowSpam}
          >
            Show likely spam
          </button>
        }
      />
    ) : (
      <Message
        icon={MagnifyingGlassMinusIcon}
        title={`No ${noun.many} found`}
        text={
          tab === "pages"
            ? "No page on this site has links from other sites yet."
            : "The crawler hasn't found links to this site yet. New sites can take a few weeks to show up."
        }
      />
    );
  }
  return (
    <>
      {status.errorMessage ? (
        <div className="o-error-strip bl-strip" role="alert">
          <WarningIcon aria-hidden />
          <span>{status.errorMessage}</span>
          {actions}
        </div>
      ) : null}
      <div className="bl-grid" data-busy={status.refreshing ? "" : undefined}>
        {children}
      </div>
    </>
  );
}

function Message({
  icon: Icon = WarningIcon,
  tone = "neutral",
  title,
  text,
  actions,
}: {
  icon?: typeof WarningIcon;
  tone?: "neutral" | "warn" | "bad";
  title: string;
  text: string;
  actions?: ReactNode;
}) {
  return (
    <div
      className="o-msg o-msg-divider"
      role={tone === "neutral" ? undefined : "alert"}
    >
      <span
        className={
          tone === "bad"
            ? "o-ic o-bad"
            : tone === "warn"
              ? "o-ic o-warn"
              : "o-ic"
        }
      >
        <Icon aria-hidden />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
      {actions ? <div className="o-actions">{actions}</div> : null}
    </div>
  );
}

export function ResultsFooter({
  noun,
  shown,
  refreshing,
  pagination,
  onPageChange,
  onPageSizeChange,
}: {
  noun: { one: string; many: string };
  shown: number;
  refreshing: boolean;
  pagination: {
    page: number;
    pageSize: number;
    totalCount: number | null;
    hasMore: boolean;
  };
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  const { page, pageSize, totalCount, hasMore } = pagination;
  const start = (page - 1) * pageSize + 1;
  const end = start + shown - 1;
  const rawPageCount =
    totalCount != null ? Math.max(1, Math.ceil(totalCount / pageSize)) : null;
  const pageCount = hasMore ? Math.max(page + 1, rawPageCount ?? 0) : page;
  const showSizes =
    (totalCount ?? (hasMore ? Infinity : shown)) > BACKLINKS_PAGE_SIZES[0];

  return (
    <footer className="o-res-foot">
      <span className="bl-foot-count o-tnum">
        {refreshing ? <Spinner size="xs" label="Updating" /> : null}
        {shown === 0
          ? totalCount != null
            ? `${fmtInt(totalCount)} ${plural(totalCount, noun)}`
            : ""
          : totalCount != null && totalCount > shown
            ? `${fmtInt(start)}–${fmtInt(end)} of ${fmtInt(totalCount)} ${noun.many}`
            : totalCount == null && (hasMore || page > 1)
              ? `${fmtInt(start)}–${fmtInt(end)} ${noun.many}`
              : `${fmtInt(shown)} ${plural(shown, noun)}`}
      </span>
      <div className="o-right">
        {showSizes ? (
          <>
            <span>Rows</span>
            <Seg
              size="sm"
              label="Rows per page"
              value={pageSize}
              onChange={onPageSizeChange}
              options={BACKLINKS_PAGE_SIZES.map((size) => ({
                value: size,
                label: String(size),
              }))}
            />
          </>
        ) : null}
        <Pager page={page} pageCount={pageCount} onPage={onPageChange} />
      </div>
    </footer>
  );
}
