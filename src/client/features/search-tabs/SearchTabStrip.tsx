import { toMozScope, type BacklinksProvider } from "@/shared/dataProviders";
import { getMozBacklinksOverview } from "@/serverFunctions/mozBacklinks";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import type { QueryKey } from "@tanstack/react-query";
import { cssVars, Spinner } from "@/client/components/optic";
import type { SearchTab } from "./types";
import {
  KEYWORD_RESEARCH_STALE_TIME_MS,
  buildKeywordResearchQueryKey,
  buildKeywordResearchRequest,
  keywordResearchQueryFn,
} from "@/client/features/keywords/hooks/useKeywordResearchData";
import {
  PROMPT_EXPLORER_STALE_TIME_MS,
  buildPromptExplorerQueryKey,
  promptExplorerQueryFn,
} from "@/client/features/ai-search/promptExplorerQuery";
import { getBacklinksOverview } from "@/serverFunctions/backlinks";
import { getDomainOverview } from "@/serverFunctions/domain";

type SearchTabQueryConfig = {
  queryKey: QueryKey;
  queryFn: () => Promise<unknown>;
  staleTime?: number;
  gcTime?: number;
};

export function SearchTabStatus({
  tab,
  projectId,
  backlinksProvider,
  active,
  onViewed,
}: {
  tab: SearchTab;
  projectId: string;
  backlinksProvider?: BacklinksProvider;
  active: boolean;
  onViewed: (tabId: string, when?: number) => void;
}) {
  const config = getSearchTabQueryConfig(projectId, tab, backlinksProvider);
  const query = useQuery({
    queryKey: config.queryKey,
    queryFn: config.queryFn,
    enabled: false,
    select: () => null,
    notifyOnChangeProps: ["dataUpdatedAt", "fetchStatus", "status"],
    staleTime: config.staleTime,
    gcTime: config.gcTime,
  });

  const isLoading = query.fetchStatus === "fetching";
  const hasResult = query.dataUpdatedAt > 0;
  const hasError = query.status === "error";
  const unviewed =
    !active &&
    hasResult &&
    (tab.viewedAt === null || tab.viewedAt < query.dataUpdatedAt);

  useEffect(() => {
    if (!active) return;
    if (!hasResult) return;
    if (tab.viewedAt !== null && tab.viewedAt >= query.dataUpdatedAt) return;
    onViewed(tab.id, query.dataUpdatedAt);
  }, [active, hasResult, onViewed, query.dataUpdatedAt, tab.id, tab.viewedAt]);

  const status = isLoading
    ? "loading"
    : hasError
      ? "error"
      : unviewed
        ? "unviewed"
        : "idle";

  return <SearchTabStatusIndicator status={status} />;
}

function SearchTabStatusIndicator({
  status,
}: {
  status: "idle" | "loading" | "unviewed" | "error";
}) {
  return (
    // Empty while idle, so the tab hides its status slot.
    <span className="grid place-items-center" aria-hidden>
      {status === "loading" ? (
        <Spinner size="xs" />
      ) : status === "error" ? (
        <i className="o-dot" style={cssVars({ "--c": "var(--o-bad)" })} />
      ) : status === "unviewed" ? (
        <i className="o-dot" style={cssVars({ "--c": "var(--o-accent)" })} />
      ) : null}
    </span>
  );
}

function getSearchTabQueryConfig(
  projectId: string,
  tab: SearchTab,
  provider?: BacklinksProvider,
): SearchTabQueryConfig {
  if (tab.input.type === "backlinks") {
    const input = tab.input;
    const moz = provider === "moz" && input.scope !== "subfolder";
    const scope = moz ? toMozScope(input.scope, input.target) : input.scope;
    return {
      queryKey: [
        moz ? "mozBacklinksOverview" : "backlinksOverview",
        projectId,
        scope,
        input.target,
      ],
      queryFn: () =>
        (moz ? getMozBacklinksOverview : getBacklinksOverview)({
          data: {
            projectId,
            target: input.target,
            scope,
          },
        }),
    };
  }

  if (tab.input.type === "prompt") {
    const input = tab.input;
    return {
      queryKey: buildPromptExplorerQueryKey(projectId, input),
      queryFn: () => promptExplorerQueryFn(projectId, input),
      staleTime: PROMPT_EXPLORER_STALE_TIME_MS,
      gcTime: PROMPT_EXPLORER_STALE_TIME_MS,
    };
  }

  if (tab.input.type === "domain") {
    const input = tab.input;
    const trimmedDomain = input.domain.trim();

    return {
      queryKey: [
        "domain-overview",
        projectId,
        trimmedDomain,
        input.scope,
        input.locationCode,
      ],
      queryFn: () =>
        getDomainOverview({
          data: {
            projectId,
            domain: trimmedDomain,
            scope: input.scope,
            locationCode: input.locationCode,
          },
        }),
      staleTime: 5 * 60_000,
    };
  }

  const input = tab.input;
  const request = buildKeywordResearchRequest({
    projectId,
    keywordInput: input.keyword,
    locationCode: input.locationCode,
    locationName: input.locationName,
    resultLimit: input.resultLimit,
    mode: input.mode,
    clickstream: input.clickstream,
    groupKeywords: input.groupKeywords,
  });

  return {
    queryKey: buildKeywordResearchQueryKey(request),
    queryFn: () => {
      if (!request) throw new Error("Tab is missing a research request");
      return keywordResearchQueryFn(request);
    },
    staleTime: KEYWORD_RESEARCH_STALE_TIME_MS,
    gcTime: KEYWORD_RESEARCH_STALE_TIME_MS,
  };
}
