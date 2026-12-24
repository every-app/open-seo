import { useFirstResult } from "@/client/hooks/useFirstResult";
import { hasKeywordWildcard } from "@/shared/keyword-wildcard";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  useKeywordControlsForm,
  type KeywordControlsValues,
} from "@/client/features/keywords/hooks/useKeywordControlsForm";
import { useKeywordFiltering } from "@/client/features/keywords/hooks/useKeywordFiltering";
import { usePreferredKeywordGrouping } from "@/client/features/keywords/hooks/usePreferredKeywordGrouping";
import { useLocalKeywordFilters } from "@/client/features/keywords/hooks/useLocalKeywordFilters";
import { useKeywordResearchData } from "@/client/features/keywords/hooks/useKeywordResearchData";
import { useKeywordSerpAnalysis } from "@/client/features/keywords/hooks/useKeywordSerpAnalysis";
import { useMoney } from "@/client/lib/useMoney";
import { captureClientEvent } from "@/client/lib/posthog";
import { useSearchHistory } from "@/client/hooks/useSearchHistory";
import {
  type KeywordMode,
  type ResultLimit,
} from "@/client/features/keywords/keywordResearchTypes";
import type { KeywordResearchRow } from "@/types/keywords";
import type { SortDir, SortField } from "@/client/features/keywords/components";
import {
  getNextSortParams,
  useSaveAndExportActions,
} from "./keywordControllerActions";
import {
  useKeywordSaveMutation,
  useKeywordSearchParams,
  useKeywordUiState,
} from "./keywordControllerInternals";
import { useKeywordOverviewState } from "./useKeywordOverviewState";

export type KeywordResearchControllerInput = {
  projectId: string;
  keywordInput: string;
  locationCode: number | undefined;
  displayedLocationCode: number;
  /** City, county, or region for local volume; undefined for national. */
  locationName: string | undefined;
  setPreferredLocationCode: (locationCode: number) => void;
  resultLimit: ResultLimit;
  keywordMode: KeywordMode;
  clickstream: boolean;
  /** Grouping of the displayed search. The toggle only applies to new searches. */
  groupKeywords: boolean;
  sortField: SortField;
  sortDir: SortDir;
  /**
   * Called when the user submits the search form. Lets the caller decide
   * whether the submission opens tabs or just rewrites the URL — the
   * controller stays agnostic.
   */
  onFormSubmit: (value: KeywordSubmitValues) => void;
};

export type KeywordSubmitValues = KeywordControlsValues & {
  groupKeywords: boolean;
};

export function useKeywordResearchController(
  input: KeywordResearchControllerInput,
) {
  const {
    displayedLocationCode,
    groupKeywords,
    locationCode,
    setPreferredLocationCode,
  } = input;
  const {
    groupKeywords: preferredGroupKeywords,
    setGroupKeywords: setPreferredGroupKeywords,
  } = usePreferredKeywordGrouping(input.projectId);
  const {
    filtersForm,
    values: filterValues,
    resetFilters,
  } = useLocalKeywordFilters(input.projectId);
  const money = useMoney();
  const uiState = useKeywordUiState(
    Object.values(filterValues).some((v) => v.trim() !== ""),
  );
  const [selectedRows, setSelectedRows] = useState<Set<string>>(new Set());
  const {
    history,
    isLoaded: historyLoaded,
    addSearch,
    removeHistoryItem,
  } = useSearchHistory(input.projectId);

  const {
    rows,
    hasSearched,
    lastSearchError,
    lastSearchKeyword,
    lastSearchLocationCode,
    researchError,
    researchMutationError,
    researchQuery,
    searchKey,
    rankingMarket,
    previewRows,
    searchedKeyword,
    isLoading,
    retryResearch,
  } = useKeywordResearchData(
    {
      projectId: input.projectId,
      keywordInput: input.keywordInput,
      locationCode,
      displayedLocationCode,
      locationName: input.locationName,
      resultLimit: input.resultLimit,
      mode: input.keywordMode,
      clickstream: input.clickstream,
      groupKeywords,
    },
    addSearch,
  );
  const firstResultRef = useFirstResult("keywords", searchKey);
  const setSearchParams = useKeywordSearchParams();
  const saveMutation = useKeywordSaveMutation(input.projectId);

  // Start the billed shallow crawl as soon as we have a real match. An
  // empty or rejected search buys nothing. A wildcard needs its final top
  // match, which may differ from either source's first suggestion.
  const firstMatch = rows[0] ?? previewRows?.[0];
  const initialKeyword = hasKeywordWildcard(searchedKeyword)
    ? (rows[0]?.keyword ?? null)
    : firstMatch
      ? searchedKeyword
      : null;
  const {
    setSerpKeyword,
    serpPage,
    setSerpPage,
    SERP_PAGE_SIZE,
    serpResults,
    activeSerpKeyword,
    serpLoading,
    serpLoadingMore,
    canLoadMoreSerp,
    deepFetchFailed,
    retrySerp,
    serpError,
    serpOutOfCredits,
    serpRetrying,
  } = useKeywordSerpAnalysis({
    projectId: input.projectId,
    locationCode,
    locationName: input.locationName,
    searchKey,
    rankingMarket,
    initialKeyword,
  });

  const previousSearchKeyRef = useRef(searchKey);
  const { setSelectedKeyword } = uiState;
  useEffect(() => {
    if (previousSearchKeyRef.current === searchKey) return;
    previousSearchKeyRef.current = searchKey;
    setSelectedRows(new Set());
    setSelectedKeyword(null);
  }, [searchKey, setSelectedKeyword]);

  const onFormSubmit = input.onFormSubmit;
  const controlsForm = useKeywordControlsForm(
    {
      ...input,
      locationCode: displayedLocationCode,
    },
    (value) => {
      setPreferredLocationCode(value.locationCode);
      onFormSubmit({ ...value, groupKeywords: preferredGroupKeywords });
    },
  );

  const { filteredRows, activeFilterCount } = useKeywordFiltering({
    groupKeywords,
    rows,
    money,
    searchedKeyword,
    filters: filterValues,
    sortField: input.sortField,
    sortDir: input.sortDir,
  });

  const { showApproximateMatchNotice, overviewKeyword } =
    useKeywordOverviewState({
      rows,
      searchedKeyword,
      selectedKeyword: uiState.selectedKeyword,
      hasSearched,
      isLoading,
      lastSearchError,
      keywordMode: input.keywordMode,
    });

  const retrySearch = useCallback(() => {
    void retryResearch();
  }, [retryResearch]);

  const handleSearchSubmit = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      void controlsForm.handleSubmit();
    },
    [controlsForm],
  );

  const toggleSort = useCallback(
    (field: SortField) => {
      setSearchParams(getNextSortParams(input.sortField, input.sortDir, field));
    },
    [input.sortDir, input.sortField, setSearchParams],
  );

  const {
    handleSaveKeywords,
    confirmSave,
    selectedKeywordRows,
    exportAll,
    exportSelection,
  } = useSaveAndExportActions({
    selectedRows,
    filteredRows,
    input,
    saveKeywordsMutate: saveMutation.mutate,
    setShowSaveDialog: uiState.setShowSaveDialog,
  });

  const handleRowClick = (row: KeywordResearchRow) => {
    captureClientEvent("keyword_research:serp_open");
    uiState.setSelectedKeyword(row);
    setSerpKeyword(row.keyword);
  };

  return {
    firstResultRef,
    previewRows,
    preferredGroupKeywords,
    setPreferredGroupKeywords,
    activeFilterCount,
    activeSerpKeyword,
    confirmSave,
    controlsForm,
    exportAll,
    exportSelection,
    filteredRows,
    filtersForm,
    handleRowClick,
    handleSaveKeywords,
    handleSearchSubmit,
    hasSearched,
    history,
    historyLoaded,
    isLoading,
    lastSearchKeyword,
    lastSearchLocationCode,
    locationName: input.locationName,
    mobileTab: uiState.mobileTab,
    overviewKeyword,
    removeHistoryItem,
    researchError,
    researchMutationError,
    // `isLoading` stays false while a failed query refetches.
    researchRetrying: researchQuery.isFetching,
    partialResults: researchQuery.data?.partial,
    retrySearch,
    resetFilters,
    retrySerp,
    rows,
    savePending: saveMutation.isPending,
    searchedKeyword,
    selectedRows,
    selectedKeywordRows,
    canLoadMoreSerp,
    deepFetchFailed,
    serpError,
    serpOutOfCredits,
    serpRetrying,
    serpLoading,
    serpLoadingMore,
    serpPage,
    serpResults,
    setMobileTab: uiState.setMobileTab,
    setSelectedRows,
    setSerpPage,
    setShowFilters: uiState.setShowFilters,
    setShowSaveDialog: uiState.setShowSaveDialog,
    showApproximateMatchNotice,
    showFilters: uiState.showFilters,
    showSaveDialog: uiState.showSaveDialog,
    sortDir: input.sortDir,
    sortField: input.sortField,
    toggleSort,
    SERP_PAGE_SIZE,
  };
}
