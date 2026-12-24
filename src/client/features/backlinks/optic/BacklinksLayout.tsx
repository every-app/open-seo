import { useRef, type ReactNode } from "react";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react";
import {
  PageFrame,
  PageHead,
  usePageShortcuts,
} from "@/client/components/optic";
import { SearchTabs } from "@/client/components/optic/SearchTabs";
import type { SearchTab } from "@/client/features/search-tabs/types";
import type { BacklinksSearchHistoryItem } from "@/client/hooks/useBacklinksSearchHistory";
import type { ResearchScope } from "@/shared/researchScope";
import { LookupBar } from "./LookupBar";
import { StartPanels } from "./StartPanels";
import { LoadingOverview, LookupError } from "./States";

type Lookup = { target: string; scope: ResearchScope };

/**
 * Backlinks in the Optic finish. Before a lookup: the lookup bar, past
 * lookups and suggested sites. After: the open lookups as tabs, the site at a
 * glance, then who links to it.
 */
export function BacklinksLayout({
  projectId,
  target,
  searchValues,
  onSearch,
  tabs,
  onShowRecent,
  headActions,
  start,
  overview,
  preview,
  moz,
  results,
}: {
  projectId: string;
  target: string;
  searchValues: Lookup;
  onSearch: (values: Lookup) => void;
  tabs: {
    tabs: SearchTab[];
    activeTabId: string | null;
    selectTab: (tab: SearchTab) => void;
    closeTab: (tabId: string) => void;
    markTabViewed: (tabId: string, when?: number) => void;
  };
  onShowRecent: () => void;
  /** Shown in the page head, before and after a lookup. */
  headActions?: ReactNode;
  start: {
    history: BacklinksSearchHistoryItem[];
    historyLoaded: boolean;
    onRemove: (timestamp: number) => void;
  };
  overview: {
    pending: boolean;
    /** The site at a glance, once the overview is in; null until then. */
    panel: ReactNode;
    error: unknown;
    errorMessage: string | null;
    onRetry: () => void;
    retrying: boolean;
  };
  preview?: ReactNode;
  moz?: boolean;
  results: ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  usePageShortcuts({
    "/": () => {
      const input = inputRef.current;
      input?.focus();
      input?.select();
    },
    f: () =>
      document
        .querySelector<HTMLButtonElement>("[data-filter-trigger]")
        ?.click(),
  });
  const looking = target !== "";

  return (
    <div className="o-area-backlinks">
      <PageFrame
        head={
          looking ? (
            <PageHead
              title="Backlinks"
              tabs={
                <SearchTabs
                  backlinksProvider={moz ? "moz" : "dataforseo"}
                  projectId={projectId}
                  tabs={tabs.tabs}
                  activeTabId={tabs.activeTabId}
                  onSelect={tabs.selectTab}
                  onClose={tabs.closeTab}
                  onViewed={tabs.markTabViewed}
                />
              }
              actions={
                <>
                  {headActions}
                  <button
                    type="button"
                    className="o-btn o-btn-quiet o-sm"
                    onClick={onShowRecent}
                  >
                    <ClockCounterClockwiseIcon aria-hidden />
                    Recent lookups
                  </button>
                </>
              }
            />
          ) : (
            <PageHead
              title="Backlinks"
              description="See who links to a site, the links it won and lost, and which of its pages earn them."
              actions={headActions}
            />
          )
        }
        band={
          <LookupBar
            moz={moz}
            initialValues={searchValues}
            onSubmit={onSearch}
            inputRef={inputRef}
          />
        }
      >
        {!looking ? (
          <StartPanels
            projectId={projectId}
            history={start.history}
            historyLoaded={start.historyLoaded}
            onRemove={start.onRemove}
            onLookUp={onSearch}
          />
        ) : overview.pending ? (
          <>
            <LoadingOverview
              target={target}
              scope={searchValues.scope}
              preview={preview}
              pageHistory={!!moz}
            />
            {preview ? results : null}
          </>
        ) : (
          <>
            {overview.errorMessage || !overview.panel ? (
              <LookupError
                error={overview.error}
                message={
                  overview.errorMessage ?? "Please try again in a moment."
                }
                onRetry={overview.onRetry}
                retrying={overview.retrying}
              />
            ) : null}
            {overview.panel}
            {results}
          </>
        )}
      </PageFrame>
    </div>
  );
}
