import { useState } from "react";
import { FilterControls } from "../optic/FilterControls";
import { countActiveFilters } from "../backlinksFilterTypes";
import {
  EMPTY_MOZ_FILTERS,
  MOZ_GROUPS,
  filterMozLinks,
  filterMozPages,
  filterMozDomains,
} from "./mozFilters";
import { fmtInt, Seg, Spinner, type GridSort } from "@/client/components/optic";
import { MOZ_PAGE_ROWS } from "@/shared/dataProviders";
import type { ResearchScope } from "@/shared/researchScope";
import type { BacklinksTab } from "@/types/schemas/backlinks";
import type { MozLinkStatus } from "@/types/schemas/mozBacklinks";
import { ResultsBody, type ResultsStatus } from "../optic/ResultsBody";
import { plural, ROW_NOUN, rowNoun } from "../optic/shared";
import {
  MOZ_HIGH_SPAM,
  MozDomainsTable,
  MozLinksTable,
  MozPagesTable,
} from "./MozTables";
import { onePerSite } from "./mozLinkRows";
import type { useMozBacklinksPageData } from "./useMozBacklinksPageData";
import { buildMozTabExport } from "../export";
import { ResultsHeader, VIEW_LABEL } from "../optic/ResultsHeader";

type MozData = ReturnType<typeof useMozBacklinksPageData>;

export function MozResultsPanel({
  tab,
  scope,
  spamHidden,
  siteView,
  data,
  targetHost,
  exportTarget,
  onTabChange,
  onStatusChange,
  onSpamHiddenChange,
  onSiteViewChange,
  onSort,
  onLookUp,
}: {
  tab: BacklinksTab;
  scope: ResearchScope;
  spamHidden: boolean;
  /** Links tab: each site's strongest loaded link ("one") or every link. */
  siteView: "one" | "all";
  data: MozData;
  targetHost: string;
  exportTarget: string;
  onTabChange: (tab: BacklinksTab) => void;
  onStatusChange: (status: MozLinkStatus) => void;
  onSpamHiddenChange: (hidden: boolean) => void;
  onSiteViewChange: (view: "one" | "all") => void;
  onSort: (field: string) => void;
  onLookUp: (domain: string) => void;
}) {
  const [filters, setFilters] = useState(EMPTY_MOZ_FILTERS);
  const values = filters[tab];
  const filtered = countActiveFilters(values) > 0;
  const applyFilters = (next: Record<string, string>, hidden: boolean) => {
    setFilters((current) => ({ ...current, [tab]: next }));
    if (tab !== "pages" && hidden !== spamHidden) onSpamHiddenChange(hidden);
  };
  const query = data.activeQuery;
  const onePerSiteView = tab === "backlinks" && siteView === "one";
  const noun = rowNoun(tab, !onePerSiteView);
  const sort: GridSort = { field: data.sort, dir: "desc" };
  const hideSpam = spamHidden && tab !== "pages";
  const isSpam = (score: number | null) =>
    hideSpam && score != null && score >= MOZ_HIGH_SPAM;
  // Match before grouping so a weaker matching link is still visible.
  const matchingLinks = filterMozLinks(data.links, filters.backlinks);
  const liveLinks = matchingLinks.filter((row) => !isSpam(row.sourceSpamScore));
  const links = onePerSiteView ? onePerSite(liveLinks) : liveLinks;
  const matchingDomains = filterMozDomains(data.domains, filters.domains);
  const domains = matchingDomains.filter((row) => !isSpam(row.spamScore));
  const pages = filterMozPages(data.pages, filters.pages);
  const loaded = {
    backlinks: data.links,
    domains: data.domains,
    pages: data.pages,
  }[tab].length;
  const shown = { backlinks: links, domains, pages }[tab].length;
  const hidden = {
    backlinks: matchingLinks.length - liveLinks.length,
    domains: matchingDomains.length - domains.length,
    pages: 0,
  }[tab];

  const status: ResultsStatus = {
    loading: data.overviewQuery.isPending || query.isPending,
    refreshing: query.isPlaceholderData,
    hasRows: query.data !== undefined,
    errorMessage: data.activeErrorMessage,
    error: query.error,
    budgetError: null,
    onRetry: query.retry,
    retrying: query.isFetching,
  };

  // Moz lists a site's top pages, never a page's.
  const views = (["backlinks", "domains", "pages"] as const).filter(
    (view) => !(scope === "exact_url" && view === "pages"),
  );

  return (
    <section
      className="o-panel o-results o-thick o-cast"
      inert={data.overviewQuery.isPending}
      aria-labelledby="bl-res-title"
      aria-busy={status.loading || status.refreshing}
    >
      <FilterControls<Record<string, string>>
        key={tab}
        noun={VIEW_LABEL[tab].toLowerCase()}
        groups={MOZ_GROUPS[tab]}
        empty={EMPTY_MOZ_FILTERS[tab]}
        values={values}
        spamHidden={tab === "pages" ? undefined : spamHidden}
        spamThreshold={MOZ_HIGH_SPAM}
        onApply={applyFilters}
      >
        {({ button, chips }) => (
          <ResultsHeader
            tab={tab}
            views={views}
            onTabChange={onTabChange}
            button={button}
            chips={chips}
            allLinks={siteView === "all"}
            onAllLinksChange={(all) => onSiteViewChange(all ? "all" : "one")}
            exportTarget={exportTarget}
            shown={status.hasRows ? shown : 0}
            getExportTable={() => buildMozTabExport(tab, links, domains, pages)}
            status={
              tab === "backlinks" ? (
                <Seg
                  size="sm"
                  label="Link status"
                  value={data.linkStatus}
                  onChange={onStatusChange}
                  options={[
                    { value: "live", label: "Live" },
                    { value: "lost", label: "Lost" },
                    { value: "all", label: "All" },
                  ]}
                />
              ) : null
            }
          />
        )}
      </FilterControls>

      <ResultsBody
        tab={tab}
        status={status}
        filtered={filtered}
        spamHidden={hideSpam && hidden > 0}
        spamText={`Sites with a spam score of ${MOZ_HIGH_SPAM}% or more are hidden.`}
        onShowSpam={() => onSpamHiddenChange(false)}
        noun={noun}
        isEmpty={shown === 0}
        hasMore={query.hasNextPage}
        onClearFilters={() => applyFilters(EMPTY_MOZ_FILTERS[tab], false)}
      >
        {tab === "backlinks" ? (
          <MozLinksTable
            key={`${data.linkStatus}:${siteView}`}
            loading={status.loading}
            rows={links}
            showLostDate={data.linkStatus !== "live"}
            targetHost={targetHost}
            sort={sort}
            onSort={onSort}
            onLookUp={onLookUp}
          />
        ) : tab === "domains" ? (
          <MozDomainsTable
            loading={status.loading}
            rows={domains}
            sort={sort}
            onSort={onSort}
            onLookUp={onLookUp}
          />
        ) : (
          <MozPagesTable
            loading={status.loading}
            rows={pages}
            targetHost={targetHost}
            sort={sort}
            onSort={onSort}
          />
        )}
      </ResultsBody>

      {status.loading || (loaded === 0 && !query.hasNextPage) ? null : (
        <footer className="o-res-foot">
          <span className="bl-foot-count o-tnum">
            {status.refreshing ? <Spinner size="xs" label="Updating" /> : null}
            {fmtInt(shown)} {plural(shown, noun)}
            {onePerSiteView
              ? ` from ${fmtInt(liveLinks.length)} ${plural(liveLinks.length, ROW_NOUN.allLinks)}`
              : null}
            {filtered ? (
              <span className="o-hint">
                {" "}
                · {fmtInt(loaded)} {loaded === 1 ? "row" : "rows"} loaded
              </span>
            ) : null}
            {hidden > 0 ? (
              <span className="o-hint">
                {" "}
                · {fmtInt(hidden)} likely spam hidden
              </span>
            ) : null}
          </span>
          <div className="o-right">
            {query.hasNextPage ? (
              <button
                type="button"
                className="o-btn o-btn-secondary o-sm"
                disabled={query.isFetchingNextPage}
                onClick={data.loadMore}
              >
                {query.isFetchingNextPage ? <Spinner size="xs" /> : null}
                Load {MOZ_PAGE_ROWS} more
              </button>
            ) : (
              <span className="o-hint">End of results</span>
            )}
          </div>
        </footer>
      )}
    </section>
  );
}
