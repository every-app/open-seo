import { useCallback, useMemo, type ReactNode } from "react";
import {
  TreeStructureIcon,
  MagnifyingGlassMinusIcon,
} from "@phosphor-icons/react";
import { ExportMenu, fmtInt, Spinner } from "@/client/components/optic";
import { DomainFilters } from "@/client/features/domain/components/DomainFilters";
import { DomainPagesTable } from "@/client/features/domain/components/DomainPagesTable";
import { FailedMessage } from "@/client/features/domain/components/States";
import { TableFoot } from "@/client/features/domain/components/TableFoot";
import {
  PAGE_FILTER_FIELDS,
  buildPagesClearSearchUpdate,
  buildPagesSearchUpdate,
  countPageFilterConditions,
} from "@/client/features/domain/domainFilterUtils";
import { useDomainPagesQuery } from "@/client/features/domain/hooks/useDomainPagesQuery";
import { useDomainPageFilterPreferences } from "@/client/features/domain/useDomainFilterPreferences";
import {
  EMPTY_DOMAIN_FILTERS,
  type DomainSortMode,
  type PageRow,
  type PagesFilterValues,
} from "@/client/features/domain/types";
import { pagesToTable } from "@/client/features/domain/utils";
import type { DomainOverviewRouteState } from "@/client/features/domain/domainRouteState";
import { exportRows, type ExportFormat } from "@/client/lib/exportRows";
import { useIsMobile } from "@/client/hooks/use-mobile";
import {
  MAX_DATAFORSEO_FILTER_CONDITIONS,
  type DomainSearchParams,
} from "@/types/schemas/domain";
import {
  RESEARCH_SCOPE_FILTER_SLOTS,
  type ResearchScope,
} from "@/shared/researchScope";
import { PAGE_RANGE_FILTERS, PAGE_TEXT_FILTERS } from "./filterFields";
import { OverBudgetNote } from "./OverBudgetNote";

type SearchUpdate = Partial<DomainSearchParams>;

const EMPTY_PAGES_ROWS: PageRow[] = [];

type Props = {
  projectId: string;
  /** Research target as displayed: hostname, plus the path for URL scopes. */
  target: string;
  /** Hostname only, for resolving relative result URLs. */
  hostname: string;
  scope: ResearchScope;
  siteTraffic: number | null;
  routeState: DomainOverviewRouteState;
  /** The Top keywords / Top pages tabs, given this table's row count. */
  tabs: (count: number | null) => ReactNode;
  /** Opens one page as its own Exact URL lookup, for its keywords. */
  onLookUpPage: (url: string) => void;
  setSearchParams: (updates: SearchUpdate) => void;
  onSortClick: (sort: DomainSortMode) => void;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
};

/** Top pages: filters and export in the head, the table, its pages. */
export function PagesTab({
  projectId,
  target,
  hostname,
  scope,
  siteTraffic,
  routeState,
  tabs,
  onLookUpPage,
  setSearchParams,
  onSortClick,
  onPageChange,
  onPageSizeChange,
}: Props) {
  // Scope filters consume part of DataForSEO's fixed filter budget.
  const maxConditions =
    MAX_DATAFORSEO_FILTER_CONDITIONS - RESEARCH_SCOPE_FILTER_SLOTS.pages[scope];
  const {
    filters: preferredFilters,
    save: savePreferredFilters,
    clear: clearPreferredFilters,
  } = useDomainPageFilterPreferences(`${projectId}:${target}`);
  const restoredFilters = useMemo(
    () =>
      routeState.hasAppliedPageFilters
        ? routeState.appliedPageFilters
        : preferredFilters,
    [
      preferredFilters,
      routeState.appliedPageFilters,
      routeState.hasAppliedPageFilters,
    ],
  );
  // Filters restored from the URL or saved defaults can exceed this scope's
  // tighter budget; sending them would make the server reject the whole
  // query, so hold them back and say so.
  const filtersOverBudget =
    countPageFilterConditions(restoredFilters) > maxConditions;
  const appliedFilters = filtersOverBudget
    ? EMPTY_DOMAIN_FILTERS
    : restoredFilters;
  const filtered =
    !filtersOverBudget &&
    PAGE_FILTER_FIELDS.some((key) => restoredFilters[key].trim() !== "");

  const query = useDomainPagesQuery({
    projectId,
    domain: target,
    scope,
    locationCode: routeState.sentLocationCode,
    page: routeState.page,
    pageSize: routeState.pageSize,
    sortMode: routeState.sort,
    sortOrder: routeState.order,
    appliedFilters,
    enabled: Boolean(target),
  });

  // Phones have no hover, and the actions column would push the table wider
  // than the panel.
  const isMobile = useIsMobile();
  const rows = query.data?.pages ?? EMPTY_PAGES_ROWS;
  const totalCount = query.data?.totalCount ?? null;
  const refetching = query.isFetching && query.data !== undefined;

  const applyFilters = useCallback(
    (values: PagesFilterValues) => {
      if (countPageFilterConditions(values) > maxConditions) return;
      savePreferredFilters(values);
      setSearchParams(buildPagesSearchUpdate(values));
    },
    [maxConditions, savePreferredFilters, setSearchParams],
  );

  const resetFilters = useCallback(() => {
    clearPreferredFilters();
    setSearchParams(buildPagesClearSearchUpdate());
  }, [clearPreferredFilters, setSearchParams]);

  const exportAll = (format: ExportFormat) =>
    void exportRows({
      format,
      feature: "domain_overview",
      ...pagesToTable(rows),
      filename: `${target.replaceAll("/", "-")}-pages`,
      records: rows,
    });

  let body: ReactNode;
  if (query.data === undefined && query.isError) {
    body = (
      <FailedMessage
        error={query.error}
        title="Couldn't load pages"
        fallback="Failed to load pages."
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  } else if (query.data && rows.length === 0) {
    body = (
      <div className="o-msg o-msg-divider">
        <span className="o-ic">
          <MagnifyingGlassMinusIcon aria-hidden />
        </span>
        <h3>
          {filtered
            ? "No pages match these filters"
            : "No pages with organic traffic found"}
        </h3>
        <p>
          {filtered
            ? "Try a wider range, or fewer words to include."
            : "Try a broader scope or another country."}
        </p>
        {filtered ? (
          <div className="o-actions">
            <button
              type="button"
              className="o-btn o-btn-secondary o-sm"
              onClick={resetFilters}
            >
              Clear filters
            </button>
          </div>
        ) : null}
      </div>
    );
  } else {
    body = (
      <>
        {query.isError ? (
          <FailedMessage
            inline
            error={query.error}
            title="Couldn't load pages"
            fallback="Failed to load pages."
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : null}
        {query.isPending ? (
          <p role="status" className="o-sr">
            Loading {target}’s top pages
          </p>
        ) : null}
        <div
          className="o-dom-grid"
          data-refetching={refetching ? "" : undefined}
        >
          <DomainPagesTable
            loading={query.isPending}
            domain={hostname}
            rows={rows}
            siteTraffic={siteTraffic}
            sortMode={routeState.sort}
            sortOrder={routeState.order}
            onSort={onSortClick}
            rowActions={
              isMobile
                ? undefined
                : (row) => (
                    <button
                      type="button"
                      className="o-btn o-btn-quiet o-sm o-icon-btn"
                      aria-label={`Keywords for ${row.relativePath ?? row.page}`}
                      title="Look up this page's keywords"
                      tabIndex={-1}
                      onClick={() => onLookUpPage(row.page)}
                    >
                      <TreeStructureIcon aria-hidden />
                    </button>
                  )
            }
          />
        </div>
        {query.data ? (
          <TableFoot
            noun={{ one: "page", many: "pages" }}
            page={routeState.page}
            pageSize={routeState.pageSize}
            totalCount={totalCount}
            hasNextPage={query.data.hasMore}
            loading={query.isFetching}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
          />
        ) : null}
      </>
    );
  }

  return (
    <section
      className="o-panel o-results o-thick o-cast"
      aria-label="Top pages"
      aria-busy={query.isFetching || undefined}
    >
      <header className="o-res-head">
        {tabs(query.data ? totalCount : null)}
        <DomainFilters
          values={restoredFilters}
          overBudget={filtersOverBudget}
          fields={PAGE_FILTER_FIELDS}
          text={PAGE_TEXT_FILTERS}
          ranges={PAGE_RANGE_FILTERS}
          countConditions={countPageFilterConditions}
          maxConditions={maxConditions}
          onApply={applyFilters}
          onClear={resetFilters}
        />
        <span className="o-grow" />
        {refetching ? <Spinner size="xs" label="Loading pages" /> : null}
        <ExportMenu
          disabled={rows.length === 0}
          label={`Export ${fmtInt(rows.length)} ${rows.length === 1 ? "page" : "pages"} on this page`}
          onExport={exportAll}
          onCopy={() => exportAll("copy-json")}
          copyLabel="Copy as JSON"
        />
      </header>
      {filtersOverBudget ? (
        <OverBudgetNote
          conditions={countPageFilterConditions(restoredFilters)}
          maxConditions={maxConditions}
        />
      ) : null}
      {body}
    </section>
  );
}
