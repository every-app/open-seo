import { useCallback, useEffect, useMemo, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  CopyIcon,
  MagnifyingGlassIcon,
  MagnifyingGlassMinusIcon,
} from "@phosphor-icons/react";
import {
  copyLines,
  ExportMenu,
  fmtInt,
  Spinner,
} from "@/client/components/optic";
import { DomainKeywordsTable } from "@/client/features/domain/components/DomainKeywordsTable";
import { DomainFilters } from "@/client/features/domain/components/DomainFilters";
import { FailedMessage } from "@/client/features/domain/components/States";
import { TableFoot } from "@/client/features/domain/components/TableFoot";
import {
  KEYWORD_FILTER_FIELDS,
  buildKeywordsSearchUpdate,
  countKeywordFilterConditions,
} from "@/client/features/domain/domainFilterUtils";
import { useDomainKeywordsQuery } from "@/client/features/domain/hooks/useDomainKeywordsQuery";
import { useDomainKeywordFilterPreferences } from "@/client/features/domain/useDomainFilterPreferences";
import {
  EMPTY_DOMAIN_FILTERS,
  type DomainSortMode,
  type KeywordRow,
  type KeywordsFilterValues,
} from "@/client/features/domain/types";
import { keywordsToTable } from "@/client/features/domain/utils";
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
import { useMoney } from "@/client/lib/useMoney";
import { keywordRangeFilters, KEYWORD_TEXT_FILTERS } from "./filterFields";
import { OverBudgetNote } from "./OverBudgetNote";

type SearchUpdate = Partial<DomainSearchParams>;

const EMPTY_KEYWORDS: KeywordRow[] = [];

type Props = {
  projectId: string;
  /** Research target as displayed: hostname, plus the path for URL scopes. */
  target: string;
  /** Hostname only, for resolving relative result URLs. */
  hostname: string;
  scope: ResearchScope;
  routeState: DomainOverviewRouteState;
  /** The Top keywords / Top pages tabs, given this table's row count. */
  tabs: (count: number | null) => ReactNode;
  selected: Map<string, KeywordRow>;
  onSelectedChange: (next: Map<string, KeywordRow>) => void;
  setSearchParams: (updates: SearchUpdate) => void;
  onSortClick: (sort: DomainSortMode) => void;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
};

/** Top keywords: filters and export in the head, the table, its pages. */
export function KeywordsTab({
  projectId,
  target,
  hostname,
  scope,
  routeState,
  tabs,
  selected,
  onSelectedChange,
  setSearchParams,
  onSortClick,
  onPageChange,
  onPageSizeChange,
}: Props) {
  const money = useMoney();
  // Scope filters consume part of DataForSEO's fixed filter budget.
  const maxConditions =
    MAX_DATAFORSEO_FILTER_CONDITIONS -
    RESEARCH_SCOPE_FILTER_SLOTS.keywords[scope];
  const {
    filters: preferredFilters,
    save: savePreferredFilters,
    clear: clearPreferredFilters,
  } = useDomainKeywordFilterPreferences(`${projectId}:${target}`);
  const restoredFilters = routeState.hasAppliedKeywordFilters
    ? routeState.appliedFilters
    : preferredFilters;
  // Filters restored from the URL or saved defaults can exceed this scope's
  // tighter budget; sending them would make the server reject the whole
  // query, so hold them back and say so.
  const filtersOverBudget =
    countKeywordFilterConditions(restoredFilters) > maxConditions;
  const appliedFilters = filtersOverBudget
    ? EMPTY_DOMAIN_FILTERS
    : restoredFilters;
  const filtered =
    !filtersOverBudget &&
    KEYWORD_FILTER_FIELDS.some((key) => restoredFilters[key].trim() !== "");

  const query = useDomainKeywordsQuery({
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
  const rows = query.data?.keywords ?? EMPTY_KEYWORDS;
  const totalCount = query.data?.totalCount ?? null;
  const refetching = query.isFetching && query.data !== undefined;

  // Selection lives on this page of rows: a new page, sort or filter keeps
  // only what is still on screen.
  useEffect(() => {
    if (query.isPlaceholderData) return;
    const visible = new Set(rows.map((row) => row.keyword));
    const kept = [...selected.keys()].filter((key) => visible.has(key));
    if (kept.length !== selected.size)
      onSelectedChange(new Map(kept.map((key) => [key, selected.get(key)!])));
  }, [onSelectedChange, query.isPlaceholderData, rows, selected]);

  const selection = useMemo(
    () => ({
      selected: new Set(selected.keys()),
      onChange: (next: Set<string>) =>
        onSelectedChange(
          new Map(
            rows
              .filter((row) => next.has(row.keyword))
              .map((row) => [row.keyword, row]),
          ),
        ),
    }),
    [onSelectedChange, rows, selected],
  );

  const applyFilters = useCallback(
    (values: KeywordsFilterValues) => {
      if (countKeywordFilterConditions(values) > maxConditions) return;
      savePreferredFilters(values);
      setSearchParams(buildKeywordsSearchUpdate(values));
    },
    [maxConditions, savePreferredFilters, setSearchParams],
  );

  const resetFilters = useCallback(() => {
    const update: SearchUpdate = { page: undefined };
    for (const key of KEYWORD_FILTER_FIELDS) update[key] = undefined;
    clearPreferredFilters();
    setSearchParams(update);
  }, [clearPreferredFilters, setSearchParams]);

  const exportAll = (format: ExportFormat) =>
    void exportRows({
      format,
      feature: "domain_overview",
      ...keywordsToTable(rows, money),
      filename: `${target.replaceAll("/", "-")}-keywords`,
      records: rows,
    });

  const head = (
    <header className="o-res-head">
      {tabs(query.data ? totalCount : null)}
      <DomainFilters
        values={restoredFilters}
        overBudget={filtersOverBudget}
        fields={KEYWORD_FILTER_FIELDS}
        text={KEYWORD_TEXT_FILTERS}
        ranges={keywordRangeFilters(money)}
        countConditions={countKeywordFilterConditions}
        maxConditions={maxConditions}
        onApply={applyFilters}
        onClear={resetFilters}
      />
      <span className="o-grow" />
      {refetching ? <Spinner size="xs" label="Loading keywords" /> : null}
      <ExportMenu
        disabled={rows.length === 0}
        label={`Export ${fmtInt(rows.length)} ${rows.length === 1 ? "keyword" : "keywords"} on this page`}
        onExport={exportAll}
        onCopy={() => exportAll("copy-json")}
        copyLabel="Copy as JSON"
      />
    </header>
  );

  let body: ReactNode;
  if (query.data === undefined && query.isError) {
    body = (
      <FailedMessage
        error={query.error}
        title="Couldn't load keywords"
        fallback="Failed to load keywords."
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  } else if (query.data && rows.length === 0) {
    body = filtered ? (
      <div className="o-msg o-msg-divider">
        <span className="o-ic">
          <MagnifyingGlassMinusIcon aria-hidden />
        </span>
        <h3>No keywords match these filters</h3>
        <p>Try a wider range, or fewer words to include.</p>
        <div className="o-actions">
          <button
            type="button"
            className="o-btn o-btn-secondary o-sm"
            onClick={resetFilters}
          >
            Clear filters
          </button>
        </div>
      </div>
    ) : (
      <div className="o-msg o-msg-divider">
        <span className="o-ic">
          <MagnifyingGlassMinusIcon aria-hidden />
        </span>
        <h3>No ranking keywords found</h3>
        <p>Try a broader scope or another country.</p>
      </div>
    );
  } else {
    body = (
      <>
        {query.isError ? (
          <FailedMessage
            inline
            error={query.error}
            title="Couldn't load keywords"
            fallback="Failed to load keywords."
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : null}
        {query.isPending ? (
          <p role="status" className="o-sr">
            Loading the keywords {target} ranks for
          </p>
        ) : null}
        <div
          className="o-dom-grid"
          data-refetching={refetching ? "" : undefined}
        >
          <DomainKeywordsTable
            loading={query.isPending}
            domain={hostname}
            rows={rows}
            money={money}
            sortMode={routeState.sort}
            sortOrder={routeState.order}
            onSort={onSortClick}
            selection={selection}
            rowActions={
              isMobile
                ? undefined
                : (row) => (
                    <>
                      <Link
                        to="/p/$projectId/keywords"
                        params={{ projectId }}
                        search={{
                          q: row.keyword,
                          loc: routeState.sentLocationCode,
                        }}
                        className="o-btn o-btn-quiet o-sm o-icon-btn"
                        aria-label={`Research ${row.keyword}`}
                        title="Research this keyword"
                        tabIndex={-1}
                      >
                        <MagnifyingGlassIcon aria-hidden />
                      </Link>
                      <button
                        type="button"
                        className="o-btn o-btn-quiet o-sm o-icon-btn"
                        aria-label={`Copy ${row.keyword}`}
                        title="Copy keyword"
                        tabIndex={-1}
                        onClick={() => void copyLines([row.keyword])}
                      >
                        <CopyIcon aria-hidden />
                      </button>
                    </>
                  )
            }
          />
        </div>
        {query.data ? (
          <TableFoot
            noun={{ one: "keyword", many: "keywords" }}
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
      aria-label="Top keywords"
      aria-busy={query.isFetching || undefined}
    >
      {head}
      {filtersOverBudget ? (
        <OverBudgetNote
          conditions={countKeywordFilterConditions(restoredFilters)}
          maxConditions={maxConditions}
        />
      ) : null}
      {body}
    </section>
  );
}
