import { paidSearchOptions } from "@/client/lib/paidSearchOptions";
import { openKeywordResultCache } from "../keywordResultCache";
import type { KeywordResearchRow } from "@/types/keywords";
import { useEffect, useMemo, useRef } from "react";
import { useSearchPreview } from "@/client/hooks/useSearchPreview";
import { useQuery } from "@tanstack/react-query";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { captureClientEvent } from "@/client/lib/posthog";
import { normalizeKeyword } from "@/shared/keyword-text";
import { LOCATIONS } from "@/client/features/keywords/utils";
import { formatLocationLabel } from "@/shared/keyword-locations";
import { parseKeywordInput } from "@/client/features/keywords/state/keywordControllerActions";
import { researchKeywords } from "@/serverFunctions/keywords";
import type {
  KeywordMode,
  ResultLimit,
} from "@/client/features/keywords/keywordResearchTypes";
import type { SearchHistoryInput } from "@/client/hooks/useSearchHistory";

type KeywordResearchRequestInput = {
  projectId: string;
  keywordInput: string;
  locationCode: number | undefined;
  locationName: string | undefined;
  resultLimit: ResultLimit;
  mode: KeywordMode;
  clickstream: boolean;
  groupKeywords: boolean;
};

type KeywordResearchQueryInput = KeywordResearchRequestInput & {
  displayedLocationCode: number;
};

type KeywordResearchRequest = {
  projectId: string;
  keywords: string[];
  seedKeyword: string;
  locationCode: number | undefined;
  locationName: string | undefined;
  resultLimit: ResultLimit;
  mode: KeywordMode;
  clickstream: boolean;
  groupKeywords: boolean;
};

export const KEYWORD_RESEARCH_STALE_TIME_MS = 24 * 60 * 60 * 1000;

export function buildKeywordResearchRequest(
  input: KeywordResearchRequestInput,
): KeywordResearchRequest | null {
  const keywords = parseKeywordInput(input.keywordInput);
  const seedKeyword = keywords[0] ?? "";
  if (!seedKeyword) return null;

  return {
    projectId: input.projectId,
    keywords,
    seedKeyword,
    locationCode: input.locationCode,
    locationName: input.locationName,
    resultLimit: input.resultLimit,
    mode: input.mode,
    clickstream: input.clickstream,
    groupKeywords: input.groupKeywords,
  };
}

export function buildKeywordResearchQueryKey(
  request: KeywordResearchRequest | null,
) {
  return request
    ? [
        "keywordResearch",
        request.projectId,
        request.keywords.map(normalizeKeyword),
        request.locationCode,
        request.locationName,
        request.resultLimit,
        request.mode,
        request.clickstream,
        request.groupKeywords,
      ]
    : ["keywordResearch", "idle"];
}

export type RankingMarket = {
  scope: string;
  locationCode: number;
  languageCode: string;
};

export async function keywordResearchQueryFn(
  request: KeywordResearchRequest,
  onPreview?: (rows: KeywordResearchRow[], market: RankingMarket) => void,
) {
  const startedAt = performance.now();
  const cache = await openKeywordResultCache(
    buildKeywordResearchQueryKey(request),
  );
  const cached = cache?.candidate?.result.rows.length
    ? cache.candidate
    : undefined;
  const cacheMs = Math.round(performance.now() - startedAt);
  const response = await researchKeywords({
    data: {
      progressive: true,
      cachedScope: cached?.scope,
      projectId: request.projectId,
      keywords: request.keywords,
      locationCode: request.locationCode,
      locationName: request.locationName,
      resultLimit: request.resultLimit,
      mode: request.mode,
      clickstream: request.clickstream,
      groupKeywords: request.groupKeywords,
    },
  });
  if ("reuse" in response) {
    if (!cached) throw new Error("Missing keyword results");
    captureClientEvent("keyword_research:timing", {
      restored: true,
      browser_cache_ms: cacheMs,
      request_ms: Math.round(performance.now() - startedAt),
    });
    return { ...cached.result, rankingMarket: response.rankingMarket };
  }
  if ("rows" in response) return { ...response, rankingMarket: undefined };
  if ("preview" in response)
    onPreview?.(response.preview, response.rankingMarket);
  const previewMs =
    "preview" in response
      ? Math.round(performance.now() - startedAt)
      : undefined;
  const { timings, ...result } = await response.result;
  captureClientEvent("keyword_research:timing", {
    ...timings,
    browser_cache_ms: cacheMs,
    search_mode: request.mode,
    local: Boolean(request.locationName),
    restored: false,
    used_fallback: result.usedFallback,
    preview_ms: previewMs,
    request_ms: Math.round(performance.now() - startedAt),
  });
  if (result.rows.length) void cache?.save(response.scope, result);
  return { ...result, rankingMarket: response.rankingMarket };
}

export function useKeywordResearchData(
  input: KeywordResearchQueryInput,
  addSearch: (input: SearchHistoryInput) => void,
) {
  const {
    clickstream,
    groupKeywords,
    displayedLocationCode,
    keywordInput,
    locationCode,
    locationName,
    mode,
    projectId,
    resultLimit,
  } = input;
  const request = useMemo<KeywordResearchRequest | null>(
    () =>
      buildKeywordResearchRequest({
        keywordInput,
        locationCode,
        locationName,
        mode,
        projectId,
        resultLimit,
        clickstream,
        groupKeywords,
      }),
    [
      clickstream,
      groupKeywords,
      keywordInput,
      locationCode,
      locationName,
      mode,
      projectId,
      resultLimit,
    ],
  );
  const queryKey = useMemo(
    () => buildKeywordResearchQueryKey(request),
    [request],
  );
  const queryKeyString = JSON.stringify(queryKey);

  const [preview, setPreview] = useSearchPreview<{
    market: RankingMarket;
    rows: KeywordResearchRow[];
  }>(queryKey);
  const researchQuery = useQuery({
    queryKey,
    queryFn: () => {
      if (!request) {
        throw new Error("Keyword research query ran without request params");
      }

      setPreview(null);
      return keywordResearchQueryFn(request, (rows, market) =>
        setPreview({ rows, market }),
      );
    },
    ...paidSearchOptions(request !== null),
    staleTime: KEYWORD_RESEARCH_STALE_TIME_MS,
    gcTime: KEYWORD_RESEARCH_STALE_TIME_MS,
  });

  const handledSuccessKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!request || !researchQuery.isSuccess || !researchQuery.data) return;
    if (handledSuccessKeyRef.current === queryKeyString) return;
    handledSuccessKeyRef.current = queryKeyString;

    captureClientEvent("keyword_research:search_complete", {
      location_code: displayedLocationCode,
      search_mode: request.mode,
      clickstream: request.clickstream,
      local: request.locationName !== undefined,
      result_count: researchQuery.data.rows.length,
    });
  }, [
    displayedLocationCode,
    queryKeyString,
    request,
    researchQuery.data,
    researchQuery.isSuccess,
  ]);

  // A user can return to Recent searches from the first visible matches.
  // Remember the request then. Only completed results belong in the cache.
  const historyKey = useRef<string | null>(null);
  useEffect(() => {
    if (!request || (!preview?.rows.length && !researchQuery.isSuccess)) return;
    if (historyKey.current === queryKeyString) return;
    historyKey.current = queryKeyString;

    addSearch({
      keyword: request.keywords.join(", "),
      locationCode: displayedLocationCode,
      locationName: request.locationName
        ? formatLocationLabel(request.locationName)
        : LOCATIONS[displayedLocationCode] || "Unknown",
      localLocationName: request.locationName,
      mode: request.mode,
      kLimit: request.resultLimit,
      cs: request.clickstream,
      grp: request.groupKeywords,
    });
  }, [
    addSearch,
    displayedLocationCode,
    preview,
    queryKeyString,
    request,
    researchQuery.isSuccess,
  ]);

  const hasSearched = parseKeywordInput(keywordInput).length > 0;
  const rows = hasSearched ? (researchQuery.data?.rows ?? []) : [];
  const researchError =
    hasSearched && researchQuery.isError
      ? getStandardErrorMessage(researchQuery.error, "Research failed.")
      : null;

  return {
    rows,
    hasSearched,
    lastSearchError: hasSearched && researchQuery.isError,
    lastSearchKeyword: request?.seedKeyword ?? "",
    lastSearchLocationCode: displayedLocationCode,
    researchError,
    researchMutationError: researchQuery.error,
    searchedKeyword: request?.seedKeyword ?? "",
    searchKey: queryKeyString,
    rankingMarket: researchQuery.data?.rankingMarket ?? preview?.market,
    previewRows: !researchQuery.isSuccess ? preview?.rows : undefined,
    isLoading: hasSearched && researchQuery.isPending,
    researchQuery,
    retryResearch: researchQuery.refetch,
  };
}
