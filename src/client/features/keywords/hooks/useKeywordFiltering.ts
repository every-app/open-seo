import { useMemo } from "react";
import { sortBy } from "remeda";
import { parseTerms } from "@/client/features/keywords/utils";
import type { KeywordResearchRow } from "@/types/keywords";
import {
  parseIntentFilter,
  type KeywordFilterValues,
} from "@/client/features/keywords/keywordResearchTypes";
import type { SortDir, SortField } from "@/client/features/keywords/components";
import { groupSharedVolumeRows } from "@/client/features/keywords/groupSharedVolumeRows";
import { fromUsd, type Money } from "@/client/lib/money";

export function applyKeywordFiltersAndSort(params: {
  rows: KeywordResearchRow[];
  /** CPC filter bounds are in this currency. */
  money: Money;
  filters: KeywordFilterValues;
  sortField: SortField;
  sortDir: SortDir;
}): KeywordResearchRow[] {
  const includeTerms = parseTerms(params.filters.include);
  const excludeTerms = parseTerms(params.filters.exclude);
  const selectedIntents = parseIntentFilter(params.filters.intents);

  const filtered = params.rows.filter((row) => {
    const haystack = row.keyword.toLowerCase();
    if (
      includeTerms.length > 0 &&
      !includeTerms.every((term) => haystack.includes(term))
    ) {
      return false;
    }
    if (excludeTerms.some((term) => haystack.includes(term))) {
      return false;
    }

    if (selectedIntents.length > 0 && !selectedIntents.includes(row.intent)) {
      return false;
    }

    const vol = row.searchVolume ?? 0;
    const cpc = fromUsd(row.cpc ?? 0, params.money);
    const kd = row.keywordDifficulty ?? 0;

    if (params.filters.minVol && vol < Number(params.filters.minVol))
      return false;
    if (params.filters.maxVol && vol > Number(params.filters.maxVol))
      return false;
    if (params.filters.minCpc && cpc < Number(params.filters.minCpc))
      return false;
    if (params.filters.maxCpc && cpc > Number(params.filters.maxCpc))
      return false;
    if (params.filters.minKd && kd < Number(params.filters.minKd)) return false;
    if (params.filters.maxKd && kd > Number(params.filters.maxKd)) return false;
    return true;
  });

  if (params.sortField === "keyword") {
    return sortBy(filtered, [(row) => row.keyword, params.sortDir]);
  }
  if (params.sortField === "searchVolume") {
    return sortBy(filtered, [(row) => row.searchVolume ?? -1, params.sortDir]);
  }
  if (params.sortField === "cpc") {
    return sortBy(filtered, [(row) => row.cpc ?? -1, params.sortDir]);
  }
  if (params.sortField === "competition") {
    return sortBy(filtered, [(row) => row.competition ?? -1, params.sortDir]);
  }

  return sortBy(filtered, [
    (row) => row.keywordDifficulty ?? -1,
    params.sortDir,
  ]);
}

export function useKeywordFiltering(params: {
  rows: KeywordResearchRow[];
  money: Money;
  searchedKeyword: string;
  groupKeywords: boolean;
  filters: KeywordFilterValues;
  sortField: SortField;
  sortDir: SortDir;
}) {
  // Group after filtering so a variant that passes the filters on its own
  // (say, a lower difficulty) is never hidden behind one that does not.
  const filteredRows = useMemo(() => {
    const rows = applyKeywordFiltersAndSort({
      rows: params.rows,
      money: params.money,
      filters: params.filters,
      sortField: params.sortField,
      sortDir: params.sortDir,
    });
    return groupSharedVolumeRows(
      rows,
      params.searchedKeyword,
      params.groupKeywords,
    );
  }, [
    params.filters,
    params.groupKeywords,
    params.money,
    params.rows,
    params.searchedKeyword,
    params.sortDir,
    params.sortField,
  ]);

  const activeFilterCount = useMemo(
    () =>
      Object.values(params.filters).filter((value) => value.trim() !== "")
        .length,
    [params.filters],
  );

  return {
    filteredRows,
    activeFilterCount,
  };
}
