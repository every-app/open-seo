import { MOZ_HIGH_SPAM, toMozScope } from "@/shared/dataProviders";
import { ResultPreview } from "@/client/components/optic";
import { onePerSite } from "./mozLinkRows";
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
  const { target } = searchState;
  // Keep tab identity across provider changes. Only the request and the
  // visible scope picker use the narrower scope that Moz can serve.
  const scope = toMozScope(searchState.scope, target);
  const tab =
    scope === "exact_url" && searchState.tab === "pages"
      ? "backlinks"
      : searchState.tab;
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
    searchState: { ...searchState, scope, tab },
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
      preview={
        data.overviewQuery.isPending && !data.activeQuery.isPlaceholderData
          ? firstResults(tab, data, searchState)
          : null
      }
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
          key={`${scope}:${target}`}
          tab={tab}
          scope={scope}
          spamHidden={!searchState.includeSpam}
          siteView={searchState.view === "all" ? "all" : "one"}
          data={data}
          exportTarget={overview?.displayTarget || target}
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

/** Show the first matches while the monthly history is still loading. */
function firstResults(
  tab: MozBacklinksSearchState["tab"],
  data: ReturnType<typeof useMozBacklinksPageData>,
  { includeSpam, view }: MozBacklinksSearchState,
) {
  const visible = (score: number | null) =>
    includeSpam || score == null || score < MOZ_HIGH_SPAM;
  if (tab === "pages") {
    const rows = data.pages
      .slice(0, 7)
      .map((row) => ({ name: row.page, value: row.externalLinks }));
    return rows.length ? (
      <ResultPreview label="Page" metric="Linking pages" rows={rows} />
    ) : null;
  }
  if (tab === "domains") {
    const rows = data.domains
      .filter((row) => visible(row.spamScore))
      .slice(0, 7)
      .map((row) => ({ name: row.domain, value: row.linkingPages }));
    return rows.length ? (
      <ResultPreview
        label="Referring domain"
        metric="Linking pages"
        rows={rows}
      />
    ) : null;
  }
  const links = data.links.filter((row) => visible(row.sourceSpamScore));
  const rows = (view === "all" ? links : onePerSite(links))
    .slice(0, 7)
    .map((row) => ({ name: row.sourceUrl, value: row.sourcePageAuthority }));
  return rows.length ? (
    <ResultPreview label="Linking page" metric="Page authority" rows={rows} />
  ) : null;
}
