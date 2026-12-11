import { useRef } from "react";
import { ExportMenu, fmtInt, Seg } from "@/client/components/optic";
import type { SearchPerformanceTab } from "@/types/schemas/search-performance";
import type { ExportFormat } from "./actions";
import { DimensionTable, type TableQuery } from "./DimensionTable";
import { Opportunities } from "./Opportunities";
import type { Report } from "./SearchPerformanceColumns";
import type { DetailSelection } from "./searchPerformanceQueries";

/**
 * Where to act, then everything: Opportunities (queries one push from the
 * top results), and the full Queries and Pages tables. The tabs are a
 * segmented control in the panel head; views without queries show pages only.
 */
export function Results({
  report,
  stale,
  hasQueries,
  showPosition,
  tab,
  onTab,
  page,
  pageSize,
  onPage,
  onPageSize,
  tableQuery,
  filtered,
  onClearFilters,
  selected,
  onSelectedChange,
  current,
  onOpen,
  onExport,
  exporting,
}: {
  report: Report;
  /** The previous filters' data is on screen while the next loads. */
  stale: boolean;
  hasQueries: boolean;
  showPosition: boolean;
  tab: SearchPerformanceTab;
  onTab: (tab: SearchPerformanceTab) => void;
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  tableQuery: TableQuery;
  filtered: boolean;
  onClearFilters: () => void;
  selected: Set<string>;
  onSelectedChange: (next: Set<string>) => void;
  current: DetailSelection | null;
  onOpen: (selection: DetailSelection) => void;
  onExport: (format: ExportFormat) => void;
  exporting: boolean;
}) {
  const opportunities = report.strikingDistance;
  const panelRef = useRef<HTMLElement>(null);
  // A new page starts at its first row: bring the table's head back into
  // view when it has scrolled off the top.
  const reveal = () => {
    const panel = panelRef.current;
    const scroller = panel?.closest(".o-scroll");
    if (
      panel &&
      scroller &&
      panel.getBoundingClientRect().top < scroller.getBoundingClientRect().top
    )
      panel.scrollIntoView({ block: "start" });
  };
  const goToPage = (next: number) => {
    onPage(next);
    reveal();
  };
  const setPageSize = (size: number) => {
    onPageSize(size);
    reveal();
  };
  const exportCount = tab === "striking" ? opportunities.length : null;

  return (
    <section
      ref={panelRef}
      className="o-panel o-results o-thick o-cast sp-results"
      aria-labelledby="sp-results-title"
      data-stale={stale ? "" : undefined}
    >
      <header className="o-res-head">
        <h2 className="o-sr" id="sp-results-title">
          {tab === "striking"
            ? "Opportunities"
            : tab === "queries"
              ? "Queries"
              : "Pages"}
        </h2>
        {hasQueries ? (
          <Seg
            label="Table"
            value={tab}
            onChange={onTab}
            options={[
              {
                value: "striking",
                label: (
                  <span className="sp-tab-label">
                    Opportunities
                    <span className="sp-tab-n">
                      {fmtInt(opportunities.length)}
                    </span>
                  </span>
                ),
              },
              { value: "queries", label: "Queries" },
              { value: "pages", label: "Pages" },
            ]}
          />
        ) : (
          <span className="o-panel-title" aria-hidden>
            Pages
          </span>
        )}
        <span className="o-grow" />
        <ExportMenu
          disabled={stale || exporting || exportCount === 0}
          label={
            tab === "striking"
              ? `Export ${fmtInt(opportunities.length)} ${opportunities.length === 1 ? "opportunity" : "opportunities"}`
              : `Export ${tab === "queries" ? "queries" : "pages"}, up to 1,000`
          }
          onExport={onExport}
        />
      </header>
      {tab === "striking" ? (
        <Opportunities
          rows={opportunities}
          page={page}
          pageSize={pageSize}
          onPage={goToPage}
          onPageSize={setPageSize}
          filtered={filtered}
          onClearFilters={onClearFilters}
          selected={selected}
          onSelectedChange={onSelectedChange}
          current={current}
          onOpen={onOpen}
        />
      ) : (
        <DimensionTable
          // Each table keeps its own sort.
          key={tab}
          dimension={tab === "queries" ? "query" : "page"}
          showPosition={showPosition}
          query={tableQuery}
          page={page}
          pageSize={pageSize}
          onPage={goToPage}
          onPageSize={setPageSize}
          filtered={filtered}
          onClearFilters={onClearFilters}
          current={current}
          onOpen={onOpen}
        />
      )}
    </section>
  );
}
