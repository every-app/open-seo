import {
  fmtInt,
  Seg,
  Spinner,
  Switch,
  type GridSort,
} from "@/client/components/optic";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { creditsForProviderUsd } from "@/shared/billing";
import { MOZ_PAGE_ROWS, mozRowsUsd } from "@/shared/dataProviders";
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

const VIEW_LABEL: Record<BacklinksTab, string> = {
  backlinks: "Links",
  domains: "Linking domains",
  pages: "Top pages",
};

const LOAD_MORE_COST = isHostedClientAuthMode()
  ? `about ${fmtInt(creditsForProviderUsd(mozRowsUsd(MOZ_PAGE_ROWS)))} credits`
  : `${MOZ_PAGE_ROWS} Moz rows`;

const SITE_NOUN = { one: "site", many: "sites" };

type MozData = ReturnType<typeof useMozBacklinksPageData>;

/**
 * Who links here, from Moz's index. Moz pages forward 50 rows at a time with
 * no total, so the list grows with "Load more" and says what each load costs.
 * Likely spam (Moz Spam Score 31% and up) is hidden by default: most of the
 * domains Moz finds beyond DataForSEO are small, spammy sites.
 */
export function MozResultsPanel({
  tab,
  scope,
  spamHidden,
  siteView,
  data,
  targetHost,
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
  onTabChange: (tab: BacklinksTab) => void;
  onStatusChange: (status: MozLinkStatus) => void;
  onSpamHiddenChange: (hidden: boolean) => void;
  onSiteViewChange: (view: "one" | "all") => void;
  onSort: (field: string) => void;
  onLookUp: (domain: string) => void;
}) {
  const query = data.activeQuery;
  const onePerSiteView = tab === "backlinks" && siteView === "one";
  const noun = onePerSiteView ? SITE_NOUN : rowNoun(tab, true);
  const sort: GridSort = { field: data.sort, dir: "desc" };
  const hideSpam = spamHidden && tab !== "pages";
  const isSpam = (score: number | null) =>
    hideSpam && score != null && score >= MOZ_HIGH_SPAM;
  const liveLinks = data.links.filter((row) => !isSpam(row.sourceSpamScore));
  const links = onePerSiteView ? onePerSite(liveLinks) : liveLinks;
  const domains = data.domains.filter((row) => !isSpam(row.spamScore));
  const loaded =
    tab === "backlinks"
      ? data.links.length
      : tab === "domains"
        ? data.domains.length
        : data.pages.length;
  const shown =
    tab === "backlinks"
      ? links.length
      : tab === "domains"
        ? domains.length
        : data.pages.length;
  // Spam is counted in loaded rows, before links are folded into sites.
  const hidden = loaded - (tab === "backlinks" ? liveLinks.length : shown);

  const status: ResultsStatus = {
    loading: query.isPending,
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
      aria-labelledby="bl-res-title"
      aria-busy={status.loading || status.refreshing}
    >
      <header className="o-res-head bl-res-head">
        <h2 className="o-sr" id="bl-res-title">
          {VIEW_LABEL[tab]}
        </h2>
        <div className="bl-head-main">
          <Seg
            label="Show"
            value={tab}
            onChange={onTabChange}
            options={views.map((view) => ({
              value: view,
              label: VIEW_LABEL[view],
            }))}
          />
          {tab === "backlinks" ? (
            <>
              <span className="bl-head-sep" aria-hidden />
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
            </>
          ) : null}
        </div>
        <div className="bl-head-tools">
          {tab === "backlinks" ? (
            <Seg
              size="sm"
              label="Links per site"
              value={siteView}
              onChange={onSiteViewChange}
              options={[
                { value: "one", label: "One per site" },
                { value: "all", label: "All links" },
              ]}
            />
          ) : null}
          {tab === "pages" ? null : (
            <label className="bl-moz-spam">
              <Switch
                checked={spamHidden}
                onCheckedChange={onSpamHiddenChange}
                aria-label="Hide likely spam"
              />
              <span>Hide likely spam</span>
            </label>
          )}
        </div>
      </header>
      {tab === "backlinks" && data.linkStatus !== "live" ? (
        <p className="bl-scope-note bl-moz-note" role="note">
          Moz marks a link lost when its crawler next misses it, often weeks or
          months after it went. The date shown is when Moz noticed.
        </p>
      ) : null}

      <ResultsBody
        tab={tab}
        status={status}
        filtered={false}
        spamHidden={hideSpam && hidden > 0}
        spamText={`Sites with a Moz Spam Score of ${MOZ_HIGH_SPAM}% or more are hidden.`}
        onShowSpam={() => onSpamHiddenChange(false)}
        noun={noun}
        isEmpty={shown === 0 && !query.hasNextPage}
        onClearFilters={() => undefined}
      >
        {tab === "backlinks" ? (
          <MozLinksTable
            rows={links}
            targetHost={targetHost}
            sort={sort}
            onSort={onSort}
            onLookUp={onLookUp}
          />
        ) : tab === "domains" ? (
          <MozDomainsTable
            rows={domains}
            sort={sort}
            onSort={onSort}
            onLookUp={onLookUp}
          />
        ) : (
          <MozPagesTable
            rows={data.pages}
            targetHost={targetHost}
            sort={sort}
            onSort={onSort}
          />
        )}
      </ResultsBody>

      {status.loading || loaded === 0 ? null : (
        <footer className="o-res-foot">
          <span className="bl-foot-count o-tnum">
            {status.refreshing ? <Spinner size="xs" label="Updating" /> : null}
            {fmtInt(shown)} {plural(shown, noun)}
            {onePerSiteView
              ? ` from ${fmtInt(liveLinks.length)} ${plural(liveLinks.length, ROW_NOUN.allLinks)}`
              : null}
            {hidden > 0 ? (
              <span className="o-hint">
                {" "}
                · {fmtInt(hidden)} likely spam hidden
              </span>
            ) : null}
          </span>
          <div className="o-right">
            {query.hasNextPage ? (
              <>
                <span className="o-hint">
                  Moz has no total count. Each load uses {LOAD_MORE_COST}.
                </span>
                <button
                  type="button"
                  className="o-btn o-btn-secondary o-sm"
                  disabled={query.isFetchingNextPage}
                  onClick={data.loadMore}
                >
                  {query.isFetchingNextPage ? <Spinner size="xs" /> : null}
                  Load {MOZ_PAGE_ROWS} more
                </button>
              </>
            ) : (
              <span className="o-hint">End of Moz's list</span>
            )}
          </div>
        </footer>
      )}
    </section>
  );
}
