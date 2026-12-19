import { useCallback, useMemo } from "react";
import { ResultPreview, type GridSort } from "@/client/components/optic";
import { BacklinksLayout } from "./optic/BacklinksLayout";
import { ResultsPanel } from "./optic/ResultsPanel";
import { hostOf } from "./optic/cells";
import type {
  BacklinksPageProps,
  BacklinksSearchState,
  BacklinksTabRows,
} from "./backlinksPageTypes";
import {
  navigateToBacklinksSearch,
  useBacklinksPageData,
} from "./useBacklinksPageData";
import { useBacklinksDomainExpansion } from "./useBacklinksDomainExpansion";
import { useBacklinksFilters } from "./useBacklinksFilters";
import { useBacklinksSearchHistory } from "@/client/hooks/useBacklinksSearchHistory";
import {
  defaultScopeForInput,
  type ResearchScope,
} from "@/shared/researchScope";
import type { SearchTabInput } from "@/client/features/search-tabs/types";
import { useSearchTabNavigation } from "@/client/features/search-tabs/useSearchTabNavigation";
import {
  BACKLINKS_DEFAULT_SORT,
  DEFAULT_BACKLINKS_PAGE_SIZE,
} from "@/types/schemas/backlinks";

const EMPTY_ROWS: BacklinksTabRows = {
  backlinks: [],
  referringDomains: [],
  topPages: [],
};

// Text columns read A to Z first; numbers and dates, highest or newest first.
const ASCENDING_FIRST = new Set(["domain"]);

export function BacklinksPage({
  projectId,
  searchState,
  navigate,
}: BacklinksPageProps) {
  const filters = useBacklinksFilters();
  const { tab } = searchState;

  // Sort lives in the URL so sort changes and the page reset commit in one
  // navigation (no transient fetch of the old page with the new sort).
  const sort = useMemo<GridSort>(() => {
    const fallback = BACKLINKS_DEFAULT_SORT[tab];
    const field = searchState.sort ?? fallback.field;
    const order =
      searchState.order ?? (searchState.sort ? "desc" : fallback.order);
    return { field, dir: order };
  }, [searchState.order, searchState.sort, tab]);

  const updateSearch = useCallback(
    (updates: Record<string, unknown>) => {
      navigate({ search: (prev) => ({ ...prev, ...updates }), replace: true });
    },
    [navigate],
  );

  const data = useBacklinksPageData({ projectId, searchState, filters });

  const domainExpansion = useBacklinksDomainExpansion({
    projectId,
    searchState,
    rows: data.activeTabErrorMessage ? [] : (data.rowsQuery.data?.rows ?? []),
  });

  const {
    history,
    isLoaded: historyLoaded,
    addSearch,
    removeHistoryItem,
  } = useBacklinksSearchHistory(projectId);
  const urlTabInput = useMemo<SearchTabInput | null>(() => {
    if (searchState.target.trim() === "") return null;
    return {
      type: "backlinks",
      target: searchState.target,
      scope: searchState.scope,
    };
  }, [searchState.scope, searchState.target]);
  const navigateToTab = useCallback(
    (input: SearchTabInput | null) => {
      if (input?.type !== "backlinks") {
        navigate({ search: () => ({}), replace: true });
        return;
      }
      navigateToBacklinksSearch(navigate, {
        target: input.target,
        scope: input.scope,
      });
    },
    [navigate],
  );
  const searchTabs = useSearchTabNavigation({
    storageKey: `backlinks:${projectId}`,
    urlInput: urlTabInput,
    getLabel: useCallback(
      (input) => (input.type === "backlinks" ? input.target : ""),
      [],
    ),
    navigateToInput: navigateToTab,
  });
  const runSearch = (values: { target: string; scope: ResearchScope }) => {
    searchTabs.openTab({ type: "backlinks", ...values });
    navigateToBacklinksSearch(navigate, values);
    addSearch(values);
  };

  const tabRows = useMemo<BacklinksTabRows>(
    () => ({
      backlinks: data.rowsQuery.data?.rows ?? [],
      referringDomains: data.referringDomainsQuery.data?.rows ?? [],
      topPages: data.topPagesQuery.data?.rows ?? [],
    }),
    [
      data.rowsQuery.data,
      data.referringDomainsQuery.data,
      data.topPagesQuery.data,
    ],
  );
  const activeTabPage = data.activeTabQuery.data;
  const overviewData = data.overviewQuery.data;
  const filterError = data.activeTabFilterError;
  // A failed refetch keeps the loaded rows; a filter budget error hides them
  // because the query never ran for the current filters.
  const hasRows = activeTabPage !== undefined && !filterError;

  return (
    <BacklinksLayout
      projectId={projectId}
      target={searchState.target}
      searchValues={data.searchCardInitialValues}
      onSearch={runSearch}
      tabs={searchTabs}
      onShowRecent={() => {
        searchTabs.setActiveTab(null);
        navigateToTab(null);
      }}
      start={{ history, historyLoaded, onRemove: removeHistoryItem }}
      preview={
        data.overviewQuery.isPending &&
        hasRows &&
        !data.activeTabQuery.isPlaceholderData &&
        activeTabPage.rows.length ? (
          <BacklinksPreview
            tab={tab}
            rows={tabRows}
            scope={searchState.scope}
          />
        ) : null
      }
      overview={{
        // isPending (not isLoading) also covers a fetch paused while offline,
        // which would otherwise fall through to the error with no error.
        pending: data.overviewQuery.isPending,
        data: overviewData,
        error: data.overviewQuery.error,
        errorMessage: data.overviewErrorMessage,
        onRetry: () => void data.overviewQuery.refetch(),
        retrying: data.overviewQuery.isFetching,
        onShowBroken: () =>
          updateSearch({
            tab: "pages",
            sort: "brokenBacklinks",
            order: "desc",
            page: undefined,
          }),
      }}
      results={
        <ResultsPanel
          awaitingOverview={data.overviewQuery.isPending}
          tab={tab}
          scope={searchState.scope}
          allLinks={searchState.view === "all"}
          spamHidden={!searchState.includeSpam}
          rows={hasRows && !data.overviewQuery.isPending ? tabRows : EMPTY_ROWS}
          targetHost={hostOf(
            `https://${(overviewData?.target ?? searchState.target).replace(/^https?:\/\//, "")}`,
          )}
          exportTarget={overviewData?.displayTarget || searchState.target}
          filters={filters}
          sort={sort}
          onSort={(field) =>
            updateSearch({
              sort: field,
              order:
                sort.field === field
                  ? sort.dir === "desc"
                    ? "asc"
                    : "desc"
                  : ASCENDING_FIRST.has(field)
                    ? "asc"
                    : "desc",
              page: undefined,
            })
          }
          expansion={domainExpansion}
          status={{
            loading:
              data.overviewQuery.isPending ||
              (data.activeTabQuery.isPending && !filterError),
            refreshing: data.activeTabQuery.isPlaceholderData,
            hasRows,
            errorMessage: data.activeTabErrorMessage,
            error: filterError ? undefined : data.activeTabQuery.error,
            budgetError: filterError,
            onRetry: filterError
              ? undefined
              : () => void data.activeTabQuery.refetch(),
            retrying: data.activeTabQuery.isFetching,
          }}
          pagination={{
            page: searchState.page,
            pageSize: searchState.pageSize,
            totalCount: activeTabPage?.totalCount ?? null,
            hasMore: activeTabPage?.hasMore ?? false,
          }}
          onTabChange={(next: BacklinksSearchState["tab"]) =>
            updateSearch({
              tab: next === "backlinks" ? undefined : next,
              page: undefined,
              sort: undefined,
              order: undefined,
            })
          }
          onAllLinksChange={(all) =>
            updateSearch({ view: all ? "all" : undefined, page: undefined })
          }
          onApplyFilters={(next, spamHidden) => {
            if (next.tab === "backlinks") filters.backlinks.apply(next.values);
            else if (next.tab === "domains") filters.domains.apply(next.values);
            else filters.pages.apply(next.values);
            updateSearch({
              page: undefined,
              includeSpam: spamHidden ? undefined : true,
            });
          }}
          onPageChange={(nextPage) =>
            updateSearch({ page: nextPage === 1 ? undefined : nextPage })
          }
          onPageSizeChange={(nextPageSize) =>
            updateSearch({
              size:
                nextPageSize === DEFAULT_BACKLINKS_PAGE_SIZE
                  ? undefined
                  : nextPageSize,
              page: undefined,
            })
          }
          onLookUp={(domain) =>
            runSearch({ target: domain, scope: defaultScopeForInput(domain) })
          }
        />
      }
    />
  );
}

function BacklinksPreview({
  tab,
  scope,
  rows,
}: {
  tab: BacklinksSearchState["tab"];
  scope: BacklinksSearchState["scope"];
  rows: BacklinksTabRows;
}) {
  // Page and folder summaries have no chart below their metrics.
  const limit = scope === "exact_url" || scope === "subfolder" ? 3 : 7;
  if (tab === "domains")
    return (
      <ResultPreview
        label="Referring domain"
        metric="Backlinks"
        rows={rows.referringDomains
          .slice(0, limit)
          .map((row) => ({ name: row.domain, value: row.backlinks }))}
      />
    );
  if (tab === "pages")
    return (
      <ResultPreview
        label="Page"
        metric="Backlinks"
        rows={rows.topPages
          .slice(0, limit)
          .map((row) => ({ name: row.page, value: row.backlinks }))}
      />
    );
  return (
    <ResultPreview
      label="Linking page"
      metric="Link authority"
      rows={rows.backlinks.slice(0, limit).map((row) => ({
        name: row.urlFrom ?? row.domainFrom,
        value: row.rank,
      }))}
    />
  );
}
