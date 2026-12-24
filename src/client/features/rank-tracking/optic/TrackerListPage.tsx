import { useReadOnly } from "@/client/features/team/readOnly";
import { Tool } from "@/client/navigation/items";
import { ToolPageHead } from "@/client/navigation/ToolPageHead";
import { rankSummariesQueryOptions } from "@/client/features/rank-tracking/queries";
import { plural } from "./positions";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  WarningIcon,
  PlusIcon,
  MagnifyingGlassMinusIcon,
} from "@phosphor-icons/react";
import {
  fmtInt,
  PageFrame,
  Panel,
  PanelHead,
  SectionMessage,
} from "@/client/components/optic";
import { useDebouncedDraft } from "@/client/hooks/useDebouncedDraft";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { updateRankTrackingConfig } from "@/serverFunctions/rank-tracking";
import { SUBSCRIBE_ROUTE } from "@/shared/billing";
import {
  isScheduledCheckQueued,
  isScheduledRankTrackingInterval,
} from "@/shared/rank-tracking";
import type { RankTrackingListSearch } from "@/types/schemas/rank-tracking-search";
import {
  applyDomainListFilters,
  countActiveDomainListFilters,
  type DomainListFilters,
} from "../RankTrackingFilters";
import { Notice } from "@/client/components/optic";
import { ScheduledChecksNotice } from "./notices";
import { ArchiveDialog } from "./dialogs";
import { ListFilters, TrackerGrid, type ConfigSummary } from "./TrackerGrid";
import { CreditsSkipNotice, RetryButton, StartPanel } from "./ListStates";

// Below this many domains the list is short enough to scan by eye, so the
// filter controls are more chrome than help. Still shown if filters are active
// (e.g. archiving dropped the count) so they never get orphaned.
const FILTER_BAR_MIN_DOMAINS = 6;

export function TrackerListPage({
  projectId,
  search,
  onSearchChange,
  onAddDomain,
}: {
  projectId: string;
  search: RankTrackingListSearch;
  onSearchChange: (next: RankTrackingListSearch) => void;
  onAddDomain: () => void;
}) {
  const readOnly = useReadOnly();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [archiveTarget, setArchiveTarget] = useState<ConfigSummary | null>(
    null,
  );
  const [query, setQuery] = useDebouncedDraft(search.q ?? "", (q) =>
    onSearchChange({ ...search, q: q || undefined }),
  );
  const filters: DomainListFilters = {
    query,
    device: search.device ?? "all",
    locationCode: search.loc ? String(search.loc) : "all",
  };
  const setFilters = (next: DomainListFilters) => {
    setQuery(next.query);
    if (
      next.device === filters.device &&
      next.locationCode === filters.locationCode
    ) {
      return;
    }
    // Carry the typed query too, so the navigation does not revert it.
    onSearchChange({
      q: next.query || undefined,
      device: next.device === "all" ? undefined : next.device,
      loc: next.locationCode === "all" ? undefined : Number(next.locationCode),
    });
  };
  const clearFilters = () => {
    setQuery("");
    onSearchChange({});
  };

  const summariesQuery = useQuery(rankSummariesQueryOptions(projectId));
  const summaries = summariesQuery.data;
  const all = useMemo(() => summaries ?? [], [summaries]);
  const shown = applyDomainListFilters(all, filters);
  const activeFilterCount = countActiveDomainListFilters(filters);

  const archiveMutation = useMutation({
    mutationFn: (configId: string) =>
      updateRankTrackingConfig({
        data: { projectId, configId, isActive: false },
      }),
    onSuccess: () => {
      setArchiveTarget(null);
      void queryClient.invalidateQueries({
        queryKey: ["rankTrackingConfigSummaries", projectId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["rankTrackingConfigs", projectId],
      });
      toast.success("Domain archived");
    },
  });

  const open = (summary: ConfigSummary) =>
    void navigate({
      to: "/p/$projectId/rank-tracking/$configId",
      params: { projectId, configId: summary.id },
    });

  const isEmpty = summaries?.length === 0;
  const showFilters =
    all.length >= FILTER_BAR_MIN_DOMAINS || activeFilterCount > 0;
  const creditSkips = all.filter(
    (summary) => summary.lastSkipReason === "insufficient_credits",
  ).length;
  const planSkips = all.filter(
    (summary) => summary.lastSkipReason === "plan_required",
  ).length;
  const now = Date.now();
  const queued = all.filter((summary) =>
    isScheduledCheckQueued(summary, summary.checkRunning, now),
  ).length;

  return (
    <PageFrame
      head={
        <ToolPageHead
          tool={Tool.RankTracking}
          description="Where your site ranks on Google for the keywords you choose, checked on a schedule."
          actions={
            readOnly || isEmpty ? null : (
              <button
                type="button"
                className="o-btn o-btn-primary"
                onClick={onAddDomain}
              >
                <PlusIcon aria-hidden />
                Add domain
              </button>
            )
          }
        />
      }
    >
      {!readOnly && (
        <ScheduledChecksNotice
          hasScheduledCheck={all.some((summary) =>
            isScheduledRankTrackingInterval(summary.scheduleInterval),
          )}
          queued={queued}
        />
      )}
      {!readOnly && creditSkips > 0 ? (
        <CreditsSkipNotice count={creditSkips} />
      ) : null}
      {!readOnly && planSkips > 0 ? (
        <Notice
          tone="warn"
          icon={WarningIcon}
          title={`${plural(planSkips, "scheduled check")} ${planSkips === 1 ? "was" : "were"} skipped.`}
          action={
            <Link
              className="o-btn o-btn-secondary o-sm"
              to={SUBSCRIBE_ROUTE}
              search={{ upgrade: true }}
            >
              Upgrade plan
            </Link>
          }
        >
          Scheduled checks need a paid plan.
        </Notice>
      ) : null}

      {isEmpty ? (
        readOnly ? (
          <Panel>
            <SectionMessage size="page" title="No tracked domains yet" />
          </Panel>
        ) : (
          <StartPanel onAddDomain={onAddDomain} />
        )
      ) : (
        <Panel className="rt-list" labelledBy="rt-list-title">
          <PanelHead
            id="rt-list-title"
            title="Tracked domains"
            count={
              summaries
                ? activeFilterCount > 0
                  ? `${fmtInt(shown.length)} of ${fmtInt(all.length)}`
                  : fmtInt(all.length)
                : null
            }
          >
            {showFilters ? (
              <ListFilters
                all={all}
                search={search}
                filters={filters}
                activeFilterCount={activeFilterCount}
                onChange={setFilters}
                onClear={clearFilters}
              />
            ) : null}
          </PanelHead>
          {summariesQuery.isError && summaries ? (
            <div className="o-error-strip" role="alert">
              <WarningIcon aria-hidden />
              <span>
                {getStandardErrorMessage(
                  summariesQuery.error,
                  "Couldn't refresh tracked domains.",
                )}
              </span>
              <RetryButton
                busy={summariesQuery.isFetching}
                onClick={() => void summariesQuery.refetch()}
              />
            </div>
          ) : null}
          {summariesQuery.isPending ? (
            <TrackerGrid
              loading
              projectId={projectId}
              rows={[]}
              all={[]}
              onOpen={open}
              onArchive={readOnly ? undefined : setArchiveTarget}
            />
          ) : !summaries ? (
            <SectionMessage
              icon={WarningIcon}
              tone="bad"
              divider
              title="Couldn't load tracked domains"
              actions={
                <RetryButton
                  busy={summariesQuery.isFetching}
                  onClick={() => void summariesQuery.refetch()}
                />
              }
            >
              {getStandardErrorMessage(
                summariesQuery.error,
                "Something went wrong. Try again in a moment.",
              )}
            </SectionMessage>
          ) : shown.length === 0 ? (
            <SectionMessage
              icon={MagnifyingGlassMinusIcon}
              divider
              title="No tracked domains match"
              actions={
                <button
                  type="button"
                  className="o-btn o-btn-secondary o-sm"
                  onClick={clearFilters}
                >
                  Clear filters
                </button>
              }
            >
              Try another search, device or country.
            </SectionMessage>
          ) : (
            <TrackerGrid
              projectId={projectId}
              rows={shown}
              all={all}
              onOpen={open}
              onArchive={readOnly ? undefined : setArchiveTarget}
            />
          )}
        </Panel>
      )}

      <ArchiveDialog
        target={archiveTarget}
        pending={archiveMutation.isPending}
        onConfirm={(id) => archiveMutation.mutate(id)}
        onClose={() => setArchiveTarget(null)}
      />
    </PageFrame>
  );
}
