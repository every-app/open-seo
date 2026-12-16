import { paidSearchOptions } from "@/client/lib/paidSearchOptions";
import { captureClientEvent } from "@/client/lib/posthog";
import { openRankingCache } from "../keywordResultCache";
import { MAX_SERP_DEPTH } from "@/shared/serp-depth";
import { normalizeKeyword } from "@/shared/keyword-text";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { RankingMarket } from "./useKeywordResearchData";
import { useCallback, useState } from "react";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import { getSerpAnalysis } from "@/serverFunctions/keywords";

const SERP_PAGE_SIZE = 10;
/** Depth every SERP panel opens at — page 1, read and merged, ~5 credits. */
const SERP_INITIAL_DEPTH = 10;
/**
 * Depth we buy when a user pages past what's loaded. Google has no offset, so
 * this re-crawls the top of the SERP: the deeper snapshot replaces the shallow
 * one instead of extending it, and costs more.
 */
const SERP_DEEP_DEPTH = MAX_SERP_DEPTH;

export function useKeywordSerpAnalysis({
  projectId,
  locationCode,
  locationName,
  searchKey,
  rankingMarket,
  initialKeyword,
}: {
  projectId: string;
  locationCode: number | undefined;
  locationName: string | undefined;
  searchKey: string;
  rankingMarket: RankingMarket | undefined;
  initialKeyword: string | null;
}) {
  const queryClient = useQueryClient();
  const browserScope = rankingMarket?.scope;
  // Reset before observing the query. Retrying research clears the preview
  // even for the same search. Never carry a paid depth across that gap or
  // into another market.
  const [selection, setSelection] = useState<{
    searchKey: string;
    scope: string | undefined;
    keyword: string;
    page: number;
    depth: typeof SERP_INITIAL_DEPTH | typeof SERP_DEEP_DEPTH;
  } | null>(null);
  const current =
    initialKeyword &&
    selection?.searchKey === searchKey &&
    selection.scope === browserScope
      ? selection
      : null;
  if (selection && !current) setSelection(null);
  const serpKeyword = current?.keyword ?? initialKeyword;
  const serpPage = current?.page ?? 0;
  const requestedDepth = current?.depth ?? SERP_INITIAL_DEPTH;

  // Everything but the depth identifies the snapshot; the depth decides how
  // deep it goes.
  const snapshotKey = [
    "serpAnalysis",
    projectId,
    serpKeyword && normalizeKeyword(serpKeyword),
    rankingMarket?.locationCode ?? locationCode,
    locationName,
    browserScope,
  ];

  const serpQuery = useQuery({
    queryKey: [...snapshotKey, requestedDepth],
    queryFn: async () => {
      if (!serpKeyword) throw new Error("Missing ranking keyword");
      const startedAt = performance.now();
      const keyword = normalizeKeyword(serpKeyword);
      // Reuse only the first page for this authorized project and market.
      // Clicking another row or requesting more depth always goes to the server.
      const cache =
        browserScope &&
        serpKeyword === initialKeyword &&
        requestedDepth === SERP_INITIAL_DEPTH
          ? await openRankingCache(browserScope, keyword)
          : null;
      const cached = cache?.candidate;
      if (
        cached &&
        cached.scope === browserScope &&
        cached.result.items.length > 0 &&
        cached.result.depth >= requestedDepth &&
        normalizeKeyword(cached.result.requestedKeyword) === keyword
      ) {
        captureClientEvent("keyword_research:rankings_loaded", {
          depth: requestedDepth,
          restored: true,
          request_ms: Math.round(performance.now() - startedAt),
        });
        return cached.result;
      }
      const { timings, ...result } = await getSerpAnalysis({
        data: {
          projectId,
          keyword: serpKeyword,
          locationCode: rankingMarket?.locationCode ?? locationCode,
          languageCode: rankingMarket?.languageCode,
          locationName,
          depth: requestedDepth,
        },
      });
      captureClientEvent("keyword_research:rankings_loaded", {
        ...timings,
        restored: false,
        depth: requestedDepth,
        request_ms: Math.round(performance.now() - startedAt),
      });
      if (browserScope && result.items.length)
        void cache?.save(browserScope, result);
      return result;
    },
    // Keep the shallow snapshot on screen while the deeper refetch runs — but
    // only when nothing except the depth changed, so a new keyword or market
    // shows the loading state instead of the previous SERP.
    placeholderData: (previous, previousQuery) => {
      const previousKey = previousQuery?.queryKey;
      const sameSnapshot = snapshotKey.every(
        (part, index) => previousKey?.[index] === part,
      );
      return sameSnapshot ? previous : undefined;
    },
    staleTime: 60 * 60_000,
    ...paidSearchOptions(!!serpKeyword),
  });

  const { refetch: refetchSerp } = serpQuery;
  const serpResults = serpQuery.data?.items ?? [];
  const activeSerpKeyword =
    serpKeyword ?? serpQuery.data?.requestedKeyword ?? null;
  const serpLoading = !!serpKeyword && serpQuery.isLoading;
  const serpError = serpQuery.isError
    ? getStandardErrorMessage(serpQuery.error, "Failed to load SERP data.")
    : null;

  // A deeper fetch is available until the loaded snapshot is the deep one.
  const canLoadMoreSerp =
    (serpQuery.data?.depth ?? SERP_DEEP_DEPTH) < SERP_DEEP_DEPTH;
  const serpLoadingMore = serpQuery.isPlaceholderData;

  // A failed deep fetch leaves nothing on screen, and retrying it re-buys the
  // expensive call. The card offers the shallow snapshot back instead.
  const deepFetchFailed =
    serpQuery.isError && requestedDepth === SERP_DEEP_DEPTH;
  const serpOutOfCredits =
    getErrorCode(serpQuery.error) === "INSUFFICIENT_CREDITS";

  // Retrying a failed deep crawl re-buys the expensive call that just timed
  // out. Drop back to the shallow snapshot instead: it's still cached, so the
  // user gets their results back for free and can ask for more again.
  const retrySerp = useCallback(() => {
    if (requestedDepth === SERP_DEEP_DEPTH) {
      setSelection(
        (value) => value && { ...value, depth: SERP_INITIAL_DEPTH, page: 0 },
      );
      return;
    }
    void refetchSerp();
  }, [refetchSerp, requestedDepth]);

  const setSerpKeyword = useCallback(
    (keyword: string) => {
      setSelection({
        searchKey,
        scope: browserScope,
        keyword,
        depth: SERP_INITIAL_DEPTH,
        page: 0,
      });
    },
    [searchKey, browserScope],
  );

  const loadedPages = Math.max(
    1,
    Math.ceil(serpResults.length / SERP_PAGE_SIZE),
  );
  // While the deeper snapshot loads the user stays on the page they asked for;
  // once it lands, a SERP too small to fill that page falls back to the last.
  const visiblePage = serpLoadingMore
    ? serpPage
    : Math.min(serpPage, loadedPages - 1);

  function setSerpPage(nextPage: number) {
    if (!serpKeyword) return;
    const deeper =
      nextPage > visiblePage && nextPage >= loadedPages && canLoadMoreSerp;
    if (deeper) {
      // Only an explicit request for more can retry a failed deep crawl.
      // Keep successful snapshots and the shallow fallback intact.
      queryClient.removeQueries({
        queryKey: [...snapshotKey, SERP_DEEP_DEPTH],
        exact: true,
        predicate: (query) => query.state.status === "error",
      });
    }
    setSelection({
      searchKey,
      scope: browserScope,
      keyword: serpKeyword,
      page: nextPage,
      depth: deeper ? SERP_DEEP_DEPTH : requestedDepth,
    });
  }

  return {
    serpKeyword,
    setSerpKeyword,
    retrySerp,
    serpPage: visiblePage,
    setSerpPage,
    SERP_PAGE_SIZE,
    serpResults,
    activeSerpKeyword,
    serpLoading,
    serpLoadingMore,
    canLoadMoreSerp,
    deepFetchFailed,
    serpError,
    serpOutOfCredits,
    // `isLoading` stays false while a failed query refetches.
    serpRetrying: serpQuery.isFetching,
  };
}
