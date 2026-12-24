import { useMemo, type ReactNode } from "react";
import type { GridSort } from "@/client/components/optic";
import type { BacklinksTab } from "@/types/schemas/backlinks";
import type { ResearchScope } from "@/shared/researchScope";
import {
  backlinksFilterConditionLimit,
  EMPTY_BACKLINKS_FILTERS,
  EMPTY_REFERRING_DOMAINS_FILTERS,
  EMPTY_TOP_PAGES_FILTERS,
  type BacklinksTabFilterValues,
  type ReferringDomainsFilterValues,
  type TopPagesFilterValues,
} from "../backlinksFilterTypes";
import type { BacklinksTabRows } from "../backlinksPageTypes";
import { buildBacklinksTabExport } from "../export";
import type { BacklinksDomainExpansion } from "../useBacklinksDomainExpansion";
import type { BacklinksFiltersState } from "../useBacklinksFilters";
import { DomainsTable } from "./DomainsTable";
import { FilterControls } from "./FilterControls";
import { DOMAIN_GROUPS, LINK_GROUPS, PAGE_GROUPS } from "./filterGroups";
import { LinksTable } from "./LinksTable";
import { PagesTable } from "./PagesTable";
import { rowNoun } from "./shared";
import { ResultsBody, ResultsFooter, type ResultsStatus } from "./ResultsBody";
import { ResultsHeader } from "./ResultsHeader";

/**
 * Who links here, at three grains: links, referring domains, and the site's
 * top pages. One panel, one view at a time; each keeps its own filters.
 */
export function ResultsPanel({
  awaitingOverview,
  tab,
  scope,
  allLinks,
  spamHidden,
  rows,
  targetHost,
  exportTarget,
  filters,
  sort,
  onSort,
  expansion,
  status,
  pagination,
  onTabChange,
  onAllLinksChange,
  onApplyFilters,
  onPageChange,
  onPageSizeChange,
  onLookUp,
}: {
  tab: BacklinksTab;
  scope: ResearchScope;
  allLinks: boolean;
  spamHidden: boolean;
  rows: BacklinksTabRows;
  targetHost: string;
  exportTarget: string;
  filters: BacklinksFiltersState;
  sort: GridSort;
  onSort: (field: string) => void;
  expansion: BacklinksDomainExpansion;
  awaitingOverview: boolean;
  status: ResultsStatus;
  pagination: {
    page: number;
    pageSize: number;
    totalCount: number | null;
    hasMore: boolean;
  };
  onTabChange: (tab: BacklinksTab) => void;
  onAllLinksChange: (allLinks: boolean) => void;
  /** Applies one view's filters, and the spam switch on the links view. */
  onApplyFilters: (
    next:
      | { tab: "backlinks"; values: BacklinksTabFilterValues }
      | { tab: "domains"; values: ReferringDomainsFilterValues }
      | { tab: "pages"; values: TopPagesFilterValues },
    spamHidden: boolean,
  ) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  /** Opens a new lookup of a linking site. */
  onLookUp: (domain: string) => void;
}) {
  const noun = rowNoun(tab, allLinks);
  const filtered = filters[tab].activeFilterCount > 0;

  const exportTable = useMemo(
    () => buildBacklinksTabExport({ tab, rows }),
    [tab, rows],
  );
  const shown = status.hasRows ? exportTable.rows.length : 0;
  const limit = (hideSpam: boolean) =>
    backlinksFilterConditionLimit(scope, tab === "backlinks" && hideSpam);

  const views = (["backlinks", "domains", "pages"] as const).filter(
    // Referring domains can't be narrowed to a subfolder.
    (view) => !(scope === "subfolder" && view === "domains"),
  );

  const head = ({ button, chips }: { button: ReactNode; chips: ReactNode }) => (
    <ResultsHeader
      tab={tab}
      views={views}
      onTabChange={onTabChange}
      button={button}
      chips={chips}
      allLinks={allLinks}
      onAllLinksChange={onAllLinksChange}
      exportTarget={exportTarget}
      shown={shown}
      getExportTable={() => exportTable}
    />
  );

  return (
    <section
      className="o-panel o-results o-thick o-cast"
      inert={awaitingOverview}
      aria-labelledby="bl-res-title"
      aria-busy={status.loading || status.refreshing}
    >
      {tab === "backlinks" ? (
        <FilterControls
          key="backlinks"
          noun="links"
          groups={LINK_GROUPS}
          values={filters.backlinks.values}
          empty={EMPTY_BACKLINKS_FILTERS}
          limit={limit}
          spamHidden={spamHidden}
          onApply={(values, hideSpam) =>
            onApplyFilters({ tab: "backlinks", values }, hideSpam)
          }
        >
          {head}
        </FilterControls>
      ) : tab === "domains" ? (
        <FilterControls
          key="domains"
          noun="referring domains"
          groups={DOMAIN_GROUPS}
          values={filters.domains.values}
          empty={EMPTY_REFERRING_DOMAINS_FILTERS}
          limit={limit}
          onApply={(values) =>
            onApplyFilters({ tab: "domains", values }, spamHidden)
          }
        >
          {head}
        </FilterControls>
      ) : (
        <FilterControls
          key="pages"
          noun="top pages"
          groups={PAGE_GROUPS}
          values={filters.pages.values}
          empty={EMPTY_TOP_PAGES_FILTERS}
          limit={limit}
          onApply={(values) =>
            onApplyFilters({ tab: "pages", values }, spamHidden)
          }
        >
          {head}
        </FilterControls>
      )}

      <ResultsBody
        tab={tab}
        status={status}
        filtered={filtered}
        spamHidden={tab === "backlinks" && spamHidden}
        onShowSpam={() =>
          onApplyFilters(
            { tab: "backlinks", values: filters.backlinks.values },
            false,
          )
        }
        noun={noun}
        onClearFilters={() => {
          if (tab === "backlinks")
            onApplyFilters({ tab, values: EMPTY_BACKLINKS_FILTERS }, false);
          else if (tab === "domains")
            onApplyFilters(
              { tab, values: EMPTY_REFERRING_DOMAINS_FILTERS },
              spamHidden,
            );
          else
            onApplyFilters(
              { tab, values: EMPTY_TOP_PAGES_FILTERS },
              spamHidden,
            );
        }}
        isEmpty={
          (tab === "backlinks"
            ? rows.backlinks
            : tab === "domains"
              ? rows.referringDomains
              : rows.topPages
          ).length === 0
        }
      >
        {tab === "backlinks" ? (
          <LinksTable
            loading={status.loading}
            rows={rows.backlinks}
            targetHost={targetHost}
            sort={sort}
            onSort={onSort}
            expansion={allLinks ? null : expansion}
            onLookUp={onLookUp}
          />
        ) : tab === "domains" ? (
          <DomainsTable
            loading={status.loading}
            rows={rows.referringDomains}
            sort={sort}
            onSort={onSort}
            onLookUp={onLookUp}
          />
        ) : (
          <PagesTable
            loading={status.loading}
            rows={rows.topPages}
            targetHost={targetHost}
            sort={sort}
            onSort={onSort}
          />
        )}
      </ResultsBody>

      {/* Paging stays on a failed later page, so there is a way back. */}
      {status.loading ||
      status.budgetError ||
      (shown === 0 && pagination.page === 1) ? null : (
        <ResultsFooter
          noun={noun}
          shown={shown}
          refreshing={status.refreshing}
          pagination={pagination}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
        />
      )}
    </section>
  );
}
