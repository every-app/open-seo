/* eslint-disable max-lines, max-lines-per-function -- Domain Overview keeps page-only orchestration colocated to avoid fake indirection. */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useForm } from "@tanstack/react-form";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react";
import {
  PageFrame,
  PageHead,
  usePageShortcuts,
} from "@/client/components/optic";
import { SearchTabs } from "@/client/components/optic/SearchTabs";
import {
  DEFAULT_DOMAIN_KEYWORDS_PAGE_SIZE,
  type DomainSearchParams,
} from "@/types/schemas/domain";
import {
  LOCATIONS,
  isLabsLocationCode,
} from "@/client/features/keywords/locations";
import { useDomainSearchHistory } from "@/client/hooks/useDomainSearchHistory";
import type { DomainSearchHistoryItem } from "@/client/hooks/useDomainSearchHistory";
import {
  getDomainSearchChangeValidationErrors,
  getDomainSearchValidationErrors,
} from "@/client/features/domain/domainSearchValidation";
import { useDomainOverviewQuery } from "@/client/features/domain/hooks/useDomainOverviewQuery";
import { DomainSearchBar } from "@/client/features/domain/components/DomainSearchBar";
import { DomainSummary } from "@/client/features/domain/components/DomainSummary";
import { KeywordsDock } from "@/client/features/domain/components/KeywordsDock";
import { KeywordsTab } from "@/client/features/domain/components/KeywordsTab";
import { PagesTab } from "@/client/features/domain/components/PagesTab";
import { ResultTabs } from "@/client/features/domain/components/ResultTabs";
import { StartPanels } from "@/client/features/domain/components/StartPanels";
import {
  FailedMessage,
  LoadingPanels,
} from "@/client/features/domain/components/States";
import type { SearchTabInput } from "@/client/features/search-tabs/types";
import { useSearchTabNavigation } from "@/client/features/search-tabs/useSearchTabNavigation";
import {
  getDefaultSortOrder,
  getResearchInputPath,
  toSortOrderSearchParam,
  toSortSearchParam,
} from "@/client/features/domain/utils";
import {
  RESEARCH_SCOPE_LABELS,
  defaultScopeForPath,
  parseResearchTarget,
  toScopeSearchParam,
  type ResearchScope,
} from "@/shared/researchScope";
import { shouldValidateFieldOnChange } from "@/client/lib/forms";
import { buildDomainFiltersClearSearchUpdate } from "@/client/features/domain/domainFilterUtils";
import { captureClientEvent } from "@/client/lib/posthog";
import type { DomainOverviewRouteState } from "@/client/features/domain/domainRouteState";
import type {
  DomainActiveTab,
  DomainSortMode,
  KeywordRow,
  SortOrder,
} from "@/client/features/domain/types";

type Props = {
  projectId: string;
  routeState: DomainOverviewRouteState;
  navigate: (args: {
    search: (prev: Record<string, unknown>) => Record<string, unknown>;
    replace: boolean;
  }) => void;
  onShowRecentSearches: () => void;
};

type DomainNavigate = Props["navigate"];
type DomainSearchUpdate = Partial<DomainSearchParams>;

const KEYWORDS_ONLY_SORTS: ReadonlySet<DomainSortMode> = new Set([
  "rank",
  "score",
  "cpc",
]);

function getSortSearchUpdate(
  nextSort: DomainSortMode,
  nextOrder: SortOrder,
): DomainSearchUpdate {
  return {
    sort: toSortSearchParam(nextSort),
    order: toSortOrderSearchParam(nextSort, nextOrder),
    page: undefined,
  };
}

function getPageSearchUpdate(nextPage: number): DomainSearchUpdate {
  const safe = Math.max(1, Math.floor(nextPage));
  return { page: safe === 1 ? undefined : safe };
}

function getPageSizeSearchUpdate(nextSize: number): DomainSearchUpdate {
  return {
    size: nextSize === DEFAULT_DOMAIN_KEYWORDS_PAGE_SIZE ? undefined : nextSize,
    page: undefined,
  };
}

function getTabSearchUpdate(
  nextTab: DomainActiveTab,
  currentSort: DomainSortMode,
): DomainSearchUpdate {
  if (nextTab === "keywords") {
    return { tab: undefined, page: undefined };
  }

  const fallbackSortNeeded = KEYWORDS_ONLY_SORTS.has(currentSort);
  const update: DomainSearchUpdate = {
    tab: "pages",
    page: undefined,
  };
  if (fallbackSortNeeded) {
    update.sort = "traffic";
    update.order = getDefaultSortOrder("traffic");
  }
  return update;
}

function getHistorySearchUpdate(
  item: DomainSearchHistoryItem,
  defaultLocationCode: number,
): DomainSearchUpdate {
  const historyLocation =
    item.locationCode != null && isLabsLocationCode(item.locationCode)
      ? item.locationCode
      : defaultLocationCode;

  return {
    ...buildDomainFiltersClearSearchUpdate(),
    domain: item.domain,
    scope: toScopeSearchParam(item.domain, item.scope),
    subdomains: undefined,
    sort: toSortSearchParam(item.sort),
    order: undefined,
    tab: item.tab === "keywords" ? undefined : item.tab,
    loc: historyLocation === defaultLocationCode ? undefined : historyLocation,
    size: undefined,
  };
}

function getSearchSubmitUpdate({
  domain,
  scope,
  sort,
  locationCode,
  currentOrder,
  activeTab,
  defaultLocationCode,
}: {
  domain: string;
  scope: ResearchScope;
  sort: DomainSortMode;
  locationCode: number;
  currentOrder: SortOrder;
  activeTab: DomainActiveTab;
  defaultLocationCode: number;
}): DomainSearchUpdate {
  return {
    ...buildDomainFiltersClearSearchUpdate(),
    domain,
    scope: toScopeSearchParam(domain, scope),
    subdomains: undefined,
    sort: toSortSearchParam(sort),
    order: toSortOrderSearchParam(sort, currentOrder),
    tab: activeTab === "keywords" ? undefined : activeTab,
    loc: locationCode === defaultLocationCode ? undefined : locationCode,
    size: undefined,
  };
}

function useDomainOverviewState({
  navigate,
  routeState,
  projectId,
}: {
  navigate: DomainNavigate;
  routeState: DomainOverviewRouteState;
  projectId: string;
}) {
  const lastTrackedKey = useRef<string>("");
  // While editing the domain input, the scope tracks the input's default until
  // the user picks one; a pick survives further edits unless it turns invalid.
  const userPickedScope = useRef(false);

  const {
    history,
    isLoaded: historyLoaded,
    addSearch,
    removeHistoryItem,
  } = useDomainSearchHistory(projectId);

  const setSearchParams = useCallback(
    (updates: DomainSearchUpdate) => {
      navigate({
        search: (prev) => ({ ...prev, ...updates }),
        replace: true,
      });
    },
    [navigate],
  );

  const handleSortColumnClick = useCallback(
    (nextSort: DomainSortMode) => {
      const nextOrder =
        nextSort === routeState.sort
          ? routeState.order === "asc"
            ? "desc"
            : "asc"
          : getDefaultSortOrder(nextSort);
      setSearchParams(getSortSearchUpdate(nextSort, nextOrder));
    },
    [routeState.order, routeState.sort, setSearchParams],
  );

  const goToPage = useCallback(
    (nextPage: number) => {
      setSearchParams(getPageSearchUpdate(nextPage));
    },
    [setSearchParams],
  );

  const setPageSize = useCallback(
    (nextSize: number) => {
      setSearchParams(getPageSizeSearchUpdate(nextSize));
    },
    [setSearchParams],
  );

  const handleTabChange = useCallback(
    (nextTab: DomainActiveTab) => {
      setSearchParams(getTabSearchUpdate(nextTab, routeState.sort));
    },
    [routeState.sort, setSearchParams],
  );

  const handleHistorySelect = useCallback(
    (item: DomainSearchHistoryItem) => {
      setSearchParams(
        getHistorySearchUpdate(item, routeState.defaultLocationCode),
      );
    },
    [routeState.defaultLocationCode, setSearchParams],
  );

  const overviewQuery = useDomainOverviewQuery({
    projectId,
    domain: routeState.domain,
    scope: routeState.scope,
    locationCode: routeState.sentLocationCode,
  });
  const overview = overviewQuery.data ?? null;
  const isLoading = routeState.domain.trim() !== "" && overviewQuery.isLoading;

  const controlsForm = useForm({
    defaultValues: {
      domain: routeState.domain,
      scope: routeState.scope,
      locationCode: routeState.locationCode,
    },
    validators: {
      onChange: ({ formApi, value }) =>
        getDomainSearchChangeValidationErrors(
          value,
          shouldValidateFieldOnChange(formApi, "domain"),
          formApi.state.submissionAttempts > 0,
        ),
      onSubmit: ({ value }) => getDomainSearchValidationErrors(value),
    },
    onSubmit: ({ formApi, value }) => {
      const parsed = parseResearchTarget(value.domain, value.scope);
      if (!parsed.ok) return;
      const target = parsed.target;
      formApi.setFieldValue("domain", target.display);
      formApi.setFieldValue("scope", target.scope);
      setSearchParams(
        getSearchSubmitUpdate({
          domain: target.display,
          scope: target.scope,
          sort: routeState.sort,
          locationCode: value.locationCode,
          currentOrder: routeState.order,
          activeTab: routeState.tab,
          defaultLocationCode: routeState.defaultLocationCode,
        }),
      );
    },
  });

  useEffect(() => {
    userPickedScope.current = false;
    controlsForm.reset({
      domain: routeState.domain,
      scope: routeState.scope,
      locationCode: routeState.locationCode,
    });
  }, [
    controlsForm,
    routeState.domain,
    routeState.locationCode,
    routeState.scope,
  ]);

  const handleDomainChange = useCallback(
    (nextDomain: string) => {
      // An explicit pick sticks even when it stops fitting the input (e.g.
      // Subfolder after the path is deleted) — submit validation explains
      // instead of the select silently changing under the user.
      if (userPickedScope.current) return;
      const path = getResearchInputPath(nextDomain);
      const nextScope = defaultScopeForPath(path);
      if (nextScope !== controlsForm.getFieldValue("scope")) {
        controlsForm.setFieldValue("scope", nextScope);
      }
    },
    [controlsForm],
  );

  const handleScopeChange = useCallback(() => {
    userPickedScope.current = true;
  }, []);

  useEffect(() => {
    if (!overviewQuery.isSuccess || !overview) return;
    const key = `${routeState.domain}|${routeState.scope}|${routeState.locationCode}`;
    if (lastTrackedKey.current === key) return;
    lastTrackedKey.current = key;

    captureClientEvent("domain_overview:search_complete", {
      sort_mode: routeState.sort,
      scope: routeState.scope,
      result_count: overview.organicKeywords ?? 0,
      location_code: routeState.locationCode,
    });
    addSearch({
      domain: routeState.domain,
      scope: routeState.scope,
      sort: routeState.sort,
      tab: routeState.tab,
      locationCode: routeState.locationCode,
    });
  }, [
    addSearch,
    overview,
    overviewQuery.isSuccess,
    routeState.domain,
    routeState.locationCode,
    routeState.scope,
    routeState.sort,
    routeState.tab,
  ]);

  useEffect(() => {
    if (routeState.domain.trim() !== "") return;
    lastTrackedKey.current = "";
  }, [routeState.domain]);

  // One click from the start panels: the site, with the bar's defaults.
  const lookUpDomain = useCallback(
    (domain: string) => {
      setSearchParams({ domain });
    },
    [setSearchParams],
  );

  // A row in Top pages becomes its own Exact URL lookup, in a new tab, to
  // show the keywords that one page ranks for.
  const lookUpPage = useCallback(
    (url: string) => {
      const parsed = parseResearchTarget(url, "exact_url");
      if (!parsed.ok) return;
      setSearchParams(
        getSearchSubmitUpdate({
          domain: parsed.target.display,
          scope: "exact_url",
          sort: routeState.sort,
          locationCode: routeState.locationCode,
          currentOrder: routeState.order,
          activeTab: "keywords",
          defaultLocationCode: routeState.defaultLocationCode,
        }),
      );
    },
    [
      routeState.defaultLocationCode,
      routeState.locationCode,
      routeState.order,
      routeState.sort,
      setSearchParams,
    ],
  );

  // Saved keywords carry the route's market, which is the one on screen:
  // the country in the search bar only applies to the next lookup.
  const canSaveKeywords = overview?.hasData === true;

  const handleSearchSubmit = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      void controlsForm.handleSubmit();
    },
    [controlsForm],
  );

  return {
    controlsForm,
    isLoading,
    overviewQuery,
    overview,
    canSaveKeywords,
    history,
    historyLoaded,
    removeHistoryItem,
    setSearchParams,
    handleDomainChange,
    handleScopeChange,
    handleTabChange,
    handleSortColumnClick,
    handleHistorySelect,
    handleSearchSubmit,
    goToPage,
    setPageSize,
    lookUpDomain,
    lookUpPage,
  };
}

export type DomainOverviewControlsForm = ReturnType<
  typeof useDomainOverviewState
>["controlsForm"];

const NO_SELECTION = new Map<string, KeywordRow>();

export function DomainOverviewPage({
  projectId,
  routeState,
  navigate,
  onShowRecentSearches,
}: Props) {
  const state = useDomainOverviewState({
    navigate,
    routeState,
    projectId,
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const urlTabInput = useMemo<SearchTabInput | null>(() => {
    if (routeState.domain.trim() === "") return null;
    return {
      type: "domain",
      domain: routeState.domain,
      scope: routeState.scope,
      locationCode: routeState.sentLocationCode,
    };
  }, [routeState.domain, routeState.scope, routeState.sentLocationCode]);

  const navigateToSearchTab = useCallback(
    (input: SearchTabInput | null) => {
      if (input?.type !== "domain") {
        navigate({
          search: () => ({}),
          replace: true,
        });
        return;
      }

      navigate({
        search: (prev) => ({
          ...prev,
          ...buildDomainFiltersClearSearchUpdate(),
          domain: input.domain,
          scope: toScopeSearchParam(input.domain, input.scope),
          subdomains: undefined,
          sort: undefined,
          order: undefined,
          tab: undefined,
          page: undefined,
          loc: input.locationCode,
          size: undefined,
        }),
        replace: true,
      });
    },
    [navigate],
  );

  const searchTabs = useSearchTabNavigation({
    storageKey: `domain:${projectId}`,
    urlInput: urlTabInput,
    getLabel: useCallback(
      (input) => {
        if (input.type !== "domain") return "";
        const locationSuffix =
          input.locationCode == null ||
          input.locationCode === routeState.defaultLocationCode
            ? ""
            : ` ${LOCATIONS[input.locationCode] ?? input.locationCode}`;
        // A scope other than the input's own (Exact URL for a path) is named,
        // so two lookups of one URL don't share a label.
        const scopeSuffix = toScopeSearchParam(input.domain, input.scope)
          ? ` · ${RESEARCH_SCOPE_LABELS[input.scope]}`
          : "";
        return `${input.domain}${scopeSuffix}${locationSuffix}`;
      },
      [routeState.defaultLocationCode],
    ),
    navigateToInput: navigateToSearchTab,
  });

  // The selection belongs to one lookup: another site or market starts empty.
  const lookupKey = `${routeState.domain}|${routeState.scope}|${routeState.sentLocationCode}`;
  const [selection, setSelection] = useState({
    key: lookupKey,
    rows: NO_SELECTION,
  });
  const selected = selection.key === lookupKey ? selection.rows : NO_SELECTION;
  const setSelected = useCallback(
    (rows: Map<string, KeywordRow>) => setSelection({ key: lookupKey, rows }),
    [lookupKey],
  );

  usePageShortcuts({
    "/": () => {
      const input = inputRef.current;
      input?.focus();
      input?.select();
    },
    f: () =>
      document
        .querySelector<HTMLButtonElement>(
          ".o-area-domain [data-filter-trigger]",
        )
        ?.click(),
  });

  const hasLookup = routeState.domain.trim() !== "";
  const { overview, overviewQuery } = state;
  const resultTabs = (count: number | null) => (
    <ResultTabs
      value={routeState.tab}
      count={count}
      onChange={state.handleTabChange}
    />
  );

  let content: ReactNode;
  if (!hasLookup) {
    content = (
      <StartPanels
        projectId={projectId}
        history={state.history}
        historyLoaded={state.historyLoaded}
        onSelectHistory={state.handleHistorySelect}
        onRemoveHistory={state.removeHistoryItem}
        onLookUp={state.lookUpDomain}
      />
    );
  } else if (state.isLoading) {
    content = (
      <LoadingPanels target={routeState.domain} tabs={resultTabs(null)} />
    );
  } else if (overview === null) {
    // The error stays until the query for this lookup succeeds; editing the
    // form doesn't clear it.
    content = overviewQuery.isError ? (
      <section className="o-panel o-thick o-cast">
        <FailedMessage
          divider={false}
          error={overviewQuery.error}
          title="This lookup didn't go through"
          fallback="Lookup failed."
          onRetry={() => void overviewQuery.refetch()}
          retrying={overviewQuery.isFetching}
        />
      </section>
    ) : null;
  } else {
    const tableProps = {
      projectId,
      target: overview.displayTarget,
      hostname: overview.domain,
      scope: overview.scope,
      routeState,
      tabs: resultTabs,
      setSearchParams: state.setSearchParams,
      onSortClick: state.handleSortColumnClick,
      onPageChange: state.goToPage,
      onPageSizeChange: state.setPageSize,
    };
    content = (
      <>
        {overviewQuery.isError ? (
          <div className="o-panel o-thick o-cast o-dom-strip">
            <FailedMessage
              inline
              error={overviewQuery.error}
              title="This lookup didn't go through"
              fallback="Lookup failed."
              onRetry={() => void overviewQuery.refetch()}
              retrying={overviewQuery.isFetching}
            />
          </div>
        ) : null}
        <DomainSummary
          overview={overview}
          locationCode={routeState.locationCode}
        />
        {routeState.tab === "pages" ? (
          <PagesTab
            {...tableProps}
            siteTraffic={overview.hasData ? overview.organicTraffic : null}
            onLookUpPage={state.lookUpPage}
          />
        ) : (
          <KeywordsTab
            {...tableProps}
            selected={selected}
            onSelectedChange={setSelected}
          />
        )}
      </>
    );
  }

  return (
    <div className="o-area-domain contents">
      <PageFrame
        head={
          hasLookup ? (
            <PageHead
              title="Domain Overview"
              tabs={
                <SearchTabs
                  projectId={projectId}
                  tabs={searchTabs.tabs}
                  activeTabId={searchTabs.activeTabId}
                  onSelect={searchTabs.selectTab}
                  onClose={searchTabs.closeTab}
                  onViewed={searchTabs.markTabViewed}
                />
              }
              actions={
                <button
                  type="button"
                  className="o-btn o-btn-quiet o-sm"
                  onClick={() => {
                    searchTabs.setActiveTab(null);
                    onShowRecentSearches();
                  }}
                >
                  <ClockCounterClockwiseIcon aria-hidden />
                  Recent searches
                </button>
              }
            />
          ) : (
            <PageHead
              title="Domain Overview"
              description="See what brings a site its search traffic."
            />
          )
        }
        band={
          <DomainSearchBar
            controlsForm={state.controlsForm}
            inputRef={inputRef}
            onSubmit={state.handleSearchSubmit}
            onDomainChange={state.handleDomainChange}
            onScopeChange={state.handleScopeChange}
          />
        }
        dock={
          overview && routeState.tab === "keywords" ? (
            <KeywordsDock
              projectId={projectId}
              target={overview.displayTarget}
              locationCode={routeState.sentLocationCode}
              canSave={state.canSaveKeywords}
              selected={selected}
              onChange={setSelected}
            />
          ) : null
        }
      >
        {content}
      </PageFrame>
    </div>
  );
}
