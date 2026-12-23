import { toMozScope } from "@/shared/dataProviders";
import { useCallback, useMemo } from "react";
import type { ResearchScope } from "@/shared/researchScope";
import type { SearchTabInput } from "@/client/features/search-tabs/types";
import { useSearchTabNavigation } from "@/client/features/search-tabs/useSearchTabNavigation";
import { useBacklinksSearchHistory } from "@/client/hooks/useBacklinksSearchHistory";
import type { BacklinksNavigate } from "./backlinksPageTypes";
import { navigateToBacklinksSearch } from "./useBacklinksPageData";

type Lookup = { target: string; scope: ResearchScope };

/**
 * What every backlinks provider's page shares around its results: the open
 * lookups as tabs, past lookups, and running a new lookup. The URL keeps the
 * provider, so a lookup opened from either page stays on it.
 */
export function useBacklinksLookups({
  projectId,
  lookup,
  moz,
  navigate,
}: {
  projectId: string;
  lookup: Lookup;
  moz?: boolean;
  navigate: BacklinksNavigate;
}) {
  const {
    history,
    isLoaded: historyLoaded,
    addSearch,
    removeHistoryItem,
  } = useBacklinksSearchHistory(projectId);
  const urlTabInput = useMemo<SearchTabInput | null>(() => {
    if (lookup.target.trim() === "") return null;
    return { type: "backlinks", target: lookup.target, scope: lookup.scope };
  }, [lookup.scope, lookup.target]);
  const navigateToTab = useCallback(
    (input: SearchTabInput | null) => {
      if (input?.type !== "backlinks") {
        navigate({
          search: (prev) => ({ provider: prev.provider }),
          replace: true,
        });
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
  const runSearch = ({ target, scope }: Lookup) => {
    const values = {
      target,
      scope: moz && scope !== "subfolder" ? toMozScope(scope, target) : scope,
    };
    searchTabs.openTab({ type: "backlinks", ...values });
    navigateToBacklinksSearch(navigate, values);
    addSearch(values);
  };

  return {
    searchTabs,
    runSearch,
    showRecent: () => {
      searchTabs.setActiveTab(null);
      navigateToTab(null);
    },
    start: { history, historyLoaded, onRemove: removeHistoryItem },
  };
}
