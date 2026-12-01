import { plural } from "./positions";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  WarningIcon,
  InfoIcon,
  PlusIcon,
  MagnifyingGlassMinusIcon,
} from "@phosphor-icons/react";
import {
  fmtInt,
  PageFrame,
  PageHead,
  Panel,
  PanelHead,
  SectionMessage,
} from "@/client/components/optic";
import { useDebouncedDraft } from "@/client/hooks/useDebouncedDraft";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  getRankTrackingConfigSummaries,
  updateRankTrackingConfig,
} from "@/serverFunctions/rank-tracking";
import { SUBSCRIBE_ROUTE } from "@/shared/billing";
import { isScheduledRankTrackingInterval } from "@/shared/rank-tracking";
import type { RankTrackingListSearch } from "@/types/schemas/rank-tracking-search";
import {
  applyDomainListFilters,
  countActiveDomainListFilters,
  type DomainListFilters,
} from "../RankTrackingFilters";
import { ExternalTextLink, Notice, WHAT_CHANGED_URL } from "./cells";
import { ScheduledChecksPausedNotice } from "./notices";
import { ArchiveDialog } from "./dialogs";
import { ListFilters, TrackerGrid, type ConfigSummary } from "./TrackerGrid";
import {
  CreditsSkipNotice,
  ListSkeleton,
  RetryButton,
  StartPanel,
} from "./ListStates";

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

  const summariesQuery = useQuery({
    queryKey: ["rankTrackingConfigSummaries", projectId],
    queryFn: () => getRankTrackingConfigSummaries({ data: { projectId } }),
  });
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

  return (
    <PageFrame
      head={
        <PageHead
          title="Rank Tracking"
          description="Where your site ranks on Google for the keywords you choose, checked on a schedule."
          actions={
            isEmpty ? null : (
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
      <ScheduledChecksPausedNotice
        hasScheduledCheck={all.some((summary) =>
          isScheduledRankTrackingInterval(summary.scheduleInterval),
        )}
      />
      {creditSkips > 0 ? <CreditsSkipNotice count={creditSkips} /> : null}
      {planSkips > 0 ? (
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

      {/* News about how checks work, so only once there are checks; above
          the list, with the other notices. */}
      {isEmpty ? null : (
        <Notice
          icon={InfoIcon}
          title="Rank tracking now detects and replaces incomplete Google results."
        >
          Since September, Google has been serving incomplete results to all
          rank trackers.{" "}
          <ExternalTextLink href={WHAT_CHANGED_URL}>
            Read what changed
          </ExternalTextLink>
        </Notice>
      )}

      {isEmpty ? (
        <StartPanel onAddDomain={onAddDomain} />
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
            <ListSkeleton />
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
              onArchive={setArchiveTarget}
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
