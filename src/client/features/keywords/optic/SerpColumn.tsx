import { useCallback, useEffect, useRef, useState } from "react";
import {
  WarningIcon,
  CaretLeftIcon,
  CaretRightIcon,
  DownloadSimpleIcon,
  ArrowSquareOutIcon,
} from "@phosphor-icons/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import { exportRows } from "@/client/lib/exportRows";
import { MAX_SERP_DEPTH } from "@/shared/serp-depth";
import { safeHttpUrl } from "@/shared/safe-url";
import { PaidSearchActions } from "@/client/features/billing/PaidSearchActions";
import type { SerpResultItem } from "@/types/keywords";
import type { KeywordResearchControllerState } from "@/client/features/keywords/page/types";
import { Spinner, Favicon } from "@/client/components/optic";

/** The top organic results for the keyword in the overview. */
export function SerpColumn({
  controller,
}: {
  controller: KeywordResearchControllerState;
}) {
  const {
    serpResults: items,
    activeSerpKeyword: keyword,
    serpLoading: loading,
    serpLoadingMore: loadingMore,
    canLoadMoreSerp: canLoadMore,
    serpError: error,
    serpOutOfCredits: outOfCredits,
    retrySerp,
    serpRetrying: retrying,
    deepFetchFailed,
    serpPage: page,
    SERP_PAGE_SIZE: pageSize,
    setSerpPage,
  } = controller;
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const pageItems = items.slice(page * pageSize, (page + 1) * pageSize);
  const hasItems = !loading && items.length > 0;
  // Fade the list's last row while more of it is below, so it reads as scrollable.
  const bodyRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const syncMore = useCallback(() => {
    const el = bodyRef.current;
    if (el) setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 2);
  }, []);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    syncMore();
    const resize = new ResizeObserver(syncMore);
    resize.observe(el);
    if (el.firstElementChild) resize.observe(el.firstElementChild);
    return () => resize.disconnect();
  }, [syncMore, page, items.length, loading]);
  const waiting = loading || (pageItems.length === 0 && loadingMore);

  return (
    <section
      className="o-serp"
      aria-labelledby="serp-title"
      aria-busy={waiting || undefined}
    >
      <div className="o-sub-head">
        <h3 className="o-sub-title" id="serp-title">
          Top results
          {hasItems ? (
            <span className="o-hint o-tnum">{items.length} organic</span>
          ) : null}
        </h3>
        {hasItems ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <button
                  type="button"
                  className="o-btn o-btn-quiet o-sm o-icon-btn"
                  aria-label="Export top results"
                />
              }
            >
              <DownloadSimpleIcon aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 p-1.5">
              <DropdownMenuGroup>
                <DropdownMenuLabel>
                  Export {items.length} results for “{keyword}”
                </DropdownMenuLabel>
                {(["csv", "sheets"] as const).map((format) => (
                  <DropdownMenuItem
                    key={format}
                    onClick={() =>
                      void exportRows({
                        format,
                        feature: "serp_analysis",
                        headers: ["Rank", "Title", "URL", "Domain"],
                        rows: items.map((item) => [
                          item.rank,
                          item.title ?? "",
                          item.url,
                          item.domain,
                        ]),
                        filename: "serp-analysis",
                      })
                    }
                  >
                    {format === "csv"
                      ? "Download CSV"
                      : "Open in Google Sheets"}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      <div
        ref={bodyRef}
        className="o-serp-body"
        aria-live="polite"
        data-more={more ? "" : undefined}
        onScroll={syncMore}
      >
        {error && !hasItems ? (
          <SerpProblem
            error={error}
            outOfCredits={outOfCredits}
            deepFetchFailed={deepFetchFailed}
            retrying={retrying}
            onRetry={retrySerp}
          />
        ) : waiting ? (
          <SerpWaiting deep={loadingMore} />
        ) : items.length === 0 ? (
          <div className="o-msg o-compact">
            <h3>No results to show yet</h3>
            <p>
              {keyword
                ? "Google returned no organic results for this keyword."
                : "Pick a keyword to see who ranks for it."}
            </p>
          </div>
        ) : (
          <>
            {error ? (
              <div className="o-error-strip" style={{ margin: "0 0 8px" }}>
                <WarningIcon aria-hidden />
                <span>{error}</span>
                <button
                  type="button"
                  className="o-btn o-btn-secondary o-sm"
                  onClick={retrySerp}
                  disabled={retrying}
                >
                  {deepFetchFailed ? "Show top results" : "Retry"}
                </button>
              </div>
            ) : null}
            <ol className="o-serp-list">
              {pageItems.map((item) => (
                <li key={`${item.rank}-${item.url}`}>
                  <SerpRow item={item} />
                </li>
              ))}
            </ol>
          </>
        )}
      </div>

      {waiting && !hasItems ? <SerpFooterSkeleton /> : null}
      {hasItems && (totalPages > 1 || canLoadMore) ? (
        <div className="o-serp-foot">
          <span className="o-tnum">
            {page * pageSize + 1}–
            {Math.min(items.length, (page + 1) * pageSize)} of {items.length}
          </span>
          <div className="o-pager">
            {totalPages > 1 ? (
              <button
                type="button"
                className="o-btn o-btn-quiet o-sm o-icon-btn"
                aria-label="Previous results"
                disabled={page === 0}
                onClick={() => setSerpPage(page - 1)}
              >
                <CaretLeftIcon aria-hidden />
              </button>
            ) : null}
            {page + 1 < totalPages ? (
              <button
                type="button"
                className="o-btn o-btn-quiet o-sm o-icon-btn"
                aria-label="Next results"
                onClick={() => setSerpPage(page + 1)}
              >
                <CaretRightIcon aria-hidden />
              </button>
            ) : canLoadMore ? (
              // Past the loaded results, a deeper crawl is a new paid fetch. Say so.
              <button
                type="button"
                className="o-btn o-btn-secondary o-sm"
                disabled={loadingMore}
                onClick={() => setSerpPage(page + 1)}
                title={`Fetches the top ${MAX_SERP_DEPTH} results: a new, larger request that uses more credits.`}
              >
                {loadingMore ? <Spinner size="xs" /> : null}
                Load top {MAX_SERP_DEPTH}
              </button>
            ) : (
              <button
                type="button"
                className="o-btn o-btn-quiet o-sm o-icon-btn"
                aria-label="Next results"
                disabled
              >
                <CaretRightIcon aria-hidden />
              </button>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function SerpRow({ item }: { item: SerpResultItem }) {
  // Provider URLs are untrusted: only http(s) links become clickable.
  const safeUrl = safeHttpUrl(item.url);
  const domain = item.domain.replace(/^www\./, "");
  const pageTitle = item.title?.trim() ?? "";
  // The site leads, since "who ranks" is what you scan for; the page title
  // follows, muted. Without a site name the title takes the lead.
  const content = (
    <>
      <span className="o-pos">{item.rank}</span>
      <Favicon domain={domain} letter={(domain || pageTitle).charAt(0)} />
      <span className="o-url">
        {domain || pageTitle || item.url}
        {domain && pageTitle ? <span>{pageTitle}</span> : null}
      </span>
      <ArrowSquareOutIcon className="o-ext" aria-hidden />
    </>
  );
  const tooltip = [pageTitle, domain].filter(Boolean).join("\n") || item.url;
  return safeUrl ? (
    <a
      className="o-serp-row"
      href={safeUrl}
      target="_blank"
      rel="noopener noreferrer"
      title={tooltip}
    >
      {content}
    </a>
  ) : (
    <div className="o-serp-row" title={tooltip}>
      {content}
    </div>
  );
}

/** The site's favicon over its first letter, which shows if the icon can't load. */
export function SerpWaiting({ deep }: { deep: boolean }) {
  return (
    <div role="status">
      <div className="o-sr">
        <p>
          {deep
            ? `Fetching the top ${MAX_SERP_DEPTH} results. This can take up to a minute.`
            : "Fetching live search results. This can take up to a minute."}
        </p>
      </div>
      {[64, 48, 72, 40, 56, 68, 44, 60, 50, 64].map((width, index) => (
        <div key={index} className="o-serp-ghost" aria-hidden>
          <span className="o-ghost" style={{ width: 12, marginLeft: "auto" }} />
          <span className="o-ghost" style={{ width: 16, height: 16 }} />
          <span className="o-ghost" style={{ width: `${width}%` }} />
        </div>
      ))}
    </div>
  );
}

function SerpProblem({
  error,
  outOfCredits,
  deepFetchFailed,
  retrying,
  onRetry,
}: {
  error: string;
  outOfCredits: boolean;
  deepFetchFailed: boolean;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="o-msg o-compact" role="alert">
      <span className={outOfCredits ? "o-ic o-warn" : "o-ic o-bad"}>
        <WarningIcon aria-hidden />
      </span>
      <h3>
        {outOfCredits
          ? "You're out of credits"
          : "Couldn't load search results"}
      </h3>
      <p>{error}</p>
      <div className="o-actions">
        <PaidSearchActions
          outOfCredits={outOfCredits}
          onRetry={onRetry}
          retrying={retrying}
          label={deepFetchFailed ? "Show top results" : undefined}
        />
      </div>
    </div>
  );
}

export function SerpFooterSkeleton() {
  return (
    <div className="o-serp-foot" aria-hidden>
      <span className="o-ghost" style={{ width: 64 }} />
      <span
        className="o-ghost"
        style={{ width: 104, height: "var(--o-h-sm)" }}
      />
    </div>
  );
}
