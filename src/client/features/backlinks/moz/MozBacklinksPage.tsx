import { toMozScope } from "@/shared/dataProviders";
import { useCallback, useMemo } from "react";
import { defaultScopeForInput } from "@/shared/researchScope";
import type { BacklinksNavigate } from "../backlinksPageTypes";
import { BacklinksLayout } from "../optic/BacklinksLayout";
import { hostOf } from "../optic/cells";
import { useBacklinksLookups } from "../useBacklinksLookups";
import { MozOverviewPanel } from "./MozOverviewPanel";
import { MozResultsPanel } from "./MozResultsPanel";
import {
  useMozBacklinksPageData,
  type MozBacklinksSearchState,
} from "./useMozBacklinksPageData";

/** The Backlinks page answered from Moz's index. */
export function MozBacklinksPage({
  projectId,
  searchState,
  navigate,
  settings,
}: {
  projectId: string;
  searchState: MozBacklinksSearchState;
  navigate: BacklinksNavigate;
  settings: React.ReactNode;
}) {
  const { tab, target } = searchState;
  // Keep tab identity across provider changes. Only the request and the
  // visible scope picker use the narrower scope that Moz can serve.
  const scope = toMozScope(searchState.scope, target);
  const lookup = useMemo(() => ({ target, scope }), [target, scope]);
  const updateSearch = useCallback(
    (updates: Record<string, unknown>) => {
      navigate({ search: (prev) => ({ ...prev, ...updates }), replace: true });
    },
    [navigate],
  );
  const { searchTabs, runSearch, showRecent, start } = useBacklinksLookups({
    projectId,
    lookup: searchState,
    moz: true,
    navigate,
  });
  const data = useMozBacklinksPageData({
    projectId,
    searchState: { ...searchState, scope },
  });
  const overview = data.overviewQuery.data;

  return (
    <BacklinksLayout
      projectId={projectId}
      target={searchState.target}
      moz
      searchValues={lookup}
      onSearch={runSearch}
      tabs={searchTabs}
      onShowRecent={showRecent}
      headActions={settings}
      start={start}
      overview={{
        pending: data.overviewQuery.isPending,
        panel: overview ? <MozOverviewPanel data={overview} /> : null,
        error: data.overviewQuery.error,
        errorMessage: data.overviewErrorMessage,
        onRetry: () => void data.overviewQuery.refetch(),
        retrying: data.overviewQuery.isFetching,
      }}
      results={
        <MozResultsPanel
          tab={tab}
          scope={scope}
          spamHidden={!searchState.includeSpam}
          siteView={searchState.view === "all" ? "all" : "one"}
          data={data}
          targetHost={hostOf(
            `https://${(overview?.target ?? searchState.target).replace(/^https?:\/\//, "")}`,
          )}
          onTabChange={(next) =>
            updateSearch({
              tab: next === "backlinks" ? undefined : next,
              sort: undefined,
            })
          }
          onStatusChange={(status) =>
            updateSearch({ status: status === "live" ? undefined : status })
          }
          onSpamHiddenChange={(hidden) =>
            updateSearch({ includeSpam: hidden ? undefined : true })
          }
          onSiteViewChange={(view) =>
            updateSearch({ view: view === "all" ? "all" : undefined })
          }
          // Moz sorts descending only, so the URL carries the column alone.
          onSort={(field) => updateSearch({ sort: field, order: undefined })}
          onLookUp={(domain) =>
            runSearch({ target: domain, scope: defaultScopeForInput(domain) })
          }
        />
      }
    />
  );
}
