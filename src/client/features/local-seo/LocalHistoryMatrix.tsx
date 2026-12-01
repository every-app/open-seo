import { useLayoutEffect, useRef } from "react";
import { sort } from "remeda";
import { cn } from "cn";
import { cssVars } from "@/client/components/optic";
import { isLocalScanActive, LocalScanStatus } from "@/shared/local-seo";
import type { getLocalTracker } from "@/serverFunctions/local-seo";
import { checkDay, checkTime, rankBand } from "./LocalParts";

type TrackerData = Awaited<ReturnType<typeof getLocalTracker>>;

/**
 * Keywords down the side, finished checks across, oldest to newest. The
 * keyword column stays put while the checks scroll, and the newest check is in
 * view on open. A cell opens that check on the map.
 */
export function HistoryMatrix({
  data,
  rows,
  selectedKeywordId,
  selectedScanId,
  onSelect,
}: {
  data: TrackerData;
  rows: TrackerData["keywords"];
  selectedKeywordId?: string;
  selectedScanId?: string;
  onSelect: (keywordId: string, scanId?: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const checks = sort(
    data.checks.filter((check) => !isLocalScanActive(check.status)),
    (a, b) => a.createdAt.localeCompare(b.createdAt),
  );
  const ordered = sort(rows, (a, b) => a.keyword.localeCompare(b.keyword));
  // Newest check in view on open and when a check lands. While the checks
  // overflow, the keyword column takes a solid face so they can pass under it.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollLeft = el.scrollWidth;
    const resize = new ResizeObserver(() =>
      el.toggleAttribute("data-overflow", el.scrollWidth > el.clientWidth + 1),
    );
    resize.observe(el);
    return () => resize.disconnect();
  }, [checks.length]);
  const sameDay = (iso: string) =>
    checks.filter((check) => checkDay(check.createdAt) === checkDay(iso))
      .length > 1;
  return (
    <div
      ref={scroller}
      className="o-ls-hist"
      role="table"
      aria-label="Average rank per check"
      style={cssVars({
        "--hist-cols": `minmax(220px, 360px) repeat(${checks.length}, minmax(96px, 1fr))`,
      })}
    >
      <div className="o-ls-hist-row o-ls-hist-head" role="row">
        <span className="o-ls-hist-kw" role="columnheader">
          Keyword
        </span>
        {checks.map((check) => (
          <span
            key={check.id}
            role="columnheader"
            className="o-ls-hist-date"
            title={checkTime(check.createdAt)}
          >
            {sameDay(check.createdAt)
              ? checkTime(check.createdAt)
              : checkDay(check.createdAt)}
          </span>
        ))}
      </div>
      {ordered.map((row) => (
        <div
          key={row.id}
          className="o-ls-hist-row"
          role="row"
          aria-current={row.id === selectedKeywordId ? "true" : undefined}
        >
          <span className="o-ls-hist-kw" role="rowheader">
            <button
              type="button"
              title={row.keyword}
              onClick={() => onSelect(row.id)}
            >
              {row.keyword}
            </button>
          </span>
          {checks.map((check) => {
            const scan = data.scans.find(
              (candidate) =>
                candidate.checkId === check.id &&
                candidate.keywordId === row.id,
            );
            if (!scan)
              return (
                <span key={check.id} role="cell" className="o-ls-hist-cell">
                  <span className="o-nil">–</span>
                </span>
              );
            const failed = scan.status === LocalScanStatus.Failed;
            const rank = scan.summary?.averageRank;
            return (
              <span key={check.id} role="cell" className="o-ls-hist-cell">
                <button
                  type="button"
                  aria-pressed={scan.id === selectedScanId}
                  className={cn(failed && "o-ls-hist-failed")}
                  title={`${row.keyword}, ${checkTime(check.createdAt)}: open on the map`}
                  onClick={() => onSelect(row.id, scan.id)}
                >
                  {failed ? (
                    "Failed"
                  ) : rank == null ? (
                    <span className="o-nil">–</span>
                  ) : (
                    <>
                      <i
                        className="o-ls-swatch"
                        data-band={rankBand(rank)}
                        aria-hidden
                      />
                      {rank.toFixed(1)}
                    </>
                  )}
                </button>
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
