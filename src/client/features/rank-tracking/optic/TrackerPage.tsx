import { useReadOnly } from "@/client/features/team/readOnly";
import { CountryFlag } from "@/client/components/CountryFlag";
import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { WarningIcon, ArrowClockwiseIcon } from "@phosphor-icons/react";
import {
  PageFrame,
  SectionMessage,
  Spinner,
  usePageShortcuts,
} from "@/client/components/optic";
import { useHostedPlanGate } from "@/client/features/billing/HostedPlanGate";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { useMoney } from "@/client/lib/useMoney";
import {
  getLatestRankResults,
  getRankConfigTrend,
  getRankPositionMatrix,
} from "@/serverFunctions/rank-tracking";
import {
  isScheduledCheckQueued,
  isScheduledRankTrackingInterval,
} from "@/shared/rank-tracking";
import type {
  RankTrackingConfig,
  RankTrackingRow,
} from "@/types/schemas/rank-tracking";
import { type RankTrackingDetailSearch } from "@/types/schemas/rank-tracking-search";
import { exportRankTracking } from "../RankTrackingTableParts";
import { useMetricsRefresh } from "../useMetricsRefresh";
import { useRankCheckTrigger } from "../useRankCheckTrigger";
import { useRankRunPolling } from "../useRankRunPolling";
import { useSetKeywordPinned } from "../useSetKeywordPinned";
import { AddKeywordsDialog } from "./AddKeywordsDialog";
import { countMatrixRuns } from "./HistoryMatrix";
import { KeywordHistoryDialog } from "./KeywordHistoryDialog";
import { KeywordsPanel } from "./KeywordsPanel";
import { KeywordDock, RefetchErrorStrip } from "./KeywordsParts";
import { FreePlanNotice, RunNotice, ScheduledChecksNotice } from "./notices";
import { OverviewPanel } from "./OverviewPanel";
import { defaultComparePeriod, COMPARE_LABEL, type Device } from "./positions";
import { ControlBar, OverviewSkeleton, TrackerHead } from "./TrackerChrome";
import { useKeywordsAdded, useRemoveKeywords } from "./useKeywordView";
import { useKeywordRows } from "./useKeywordRows";
import { CheckDialog, RemoveDialog } from "./dialogs";

/**
 * One tracker: where its keywords rank, what moved, and every keyword with
 * its history. The bar with the device and comparison period leads, because
 * both change everything under it.
 */
export function TrackerPage({
  config,
  configs,
  projectId,
  search,
  onSearchChange,
  onEdit,
  onAddLocation,
}: {
  config: RankTrackingConfig;
  /** Every tracker in the project, for the switcher in the head. */
  configs: RankTrackingConfig[];
  projectId: string;
  search: RankTrackingDetailSearch;
  onSearchChange: (update: Partial<RankTrackingDetailSearch>) => void;
  onEdit: (keywordCount: number) => void;
  onAddLocation: (keywordCount: number) => void;
}) {
  const planStatus = useHostedPlanGate();
  const money = useMoney();
  const [addOpen, setAddOpen] = useState(false);
  const [historyRow, setHistoryRow] = useState<RankTrackingRow | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);

  const comparePeriod =
    search.compare ?? defaultComparePeriod(config.scheduleInterval);
  const since = COMPARE_LABEL[comparePeriod];
  const bothDevices = config.devices === "both";
  // A single-device config has only one device to show.
  const device: Device = bothDevices
    ? (search.device ?? "desktop")
    : config.devices === "mobile"
      ? "mobile"
      : "desktop";
  const devices: Device[] = bothDevices ? ["desktop", "mobile"] : [device];

  // The route keys this component by config, so previous data here is always
  // the same domain at another compare period.
  const resultsQuery = useQuery({
    queryKey: ["rankTrackingResults", projectId, config.id, comparePeriod],
    queryFn: () =>
      getLatestRankResults({
        data: { projectId, configId: config.id, comparePeriod },
      }),
    placeholderData: keepPreviousData,
  });
  const latestRun = useRankRunPolling(projectId, config.id);
  // Also decides the By check view: it earns its place at two checks.
  const { data: matrixCells } = useQuery({
    queryKey: ["rankPositionMatrix", projectId, config.id, device],
    queryFn: () =>
      getRankPositionMatrix({
        data: { projectId, configId: config.id, device },
      }),
  });
  const historyAvailable = countMatrixRuns(matrixCells ?? []) >= 2;
  const isRunning =
    (latestRun?.status === "pending" || latestRun?.status === "running") &&
    !latestRun?.maybeStale;
  const queued = isScheduledCheckQueued(config, isRunning, Date.now());
  const check = useRankCheckTrigger({
    config,
    isRunning,
    resultsCount: resultsQuery.data?.rows.length,
    resultsUpdatedAt: resultsQuery.dataUpdatedAt,
    projectId,
  });
  const { refresh: refreshMetrics, isRefreshing: metricsRefreshing } =
    useMetricsRefresh(projectId, config.id);
  const setKeywordPinned = useSetKeywordPinned(projectId, config.id);

  const resultsData = resultsQuery.data;
  const allRows = useMemo(() => resultsData?.rows ?? [], [resultsData]);
  const run = resultsData?.run;
  const readOnly = useReadOnly();
  const canCheck = !readOnly && planStatus === "paid";

  const view = useKeywordRows({
    money,
    allRows,
    search,
    onSearchChange,
    device,
  });
  const { filtered, selectedRows, setSelected } = view;
  const removeMutation = useRemoveKeywords(projectId, config.id, () => {
    setSelected(new Set());
    setRemoveOpen(false);
  });
  const handleKeywordsAdded = useKeywordsAdded(
    projectId,
    config.id,
    planStatus === "paid",
    () => setAddOpen(false),
  );

  const exportRows = (
    rows: RankTrackingRow[],
    format: "csv" | "sheets",
    scope?: "selection",
  ) =>
    exportRankTracking({
      format,
      rows,
      money,
      showDesktop: device === "desktop",
      showMobile: device === "mobile",
      domain: config.domain,
      locationName: config.locationName,
      scope,
    });

  usePageShortcuts({
    f: () =>
      document
        .querySelector<HTMLButtonElement>("[data-filter-trigger]")
        ?.click(),
  });

  const status: "loading" | "error" | "ready" = resultsQuery.data
    ? "ready"
    : resultsQuery.isError
      ? "error"
      : "loading";
  const viewMode =
    historyAvailable && search.view === "history" ? "history" : "table";

  return (
    <>
      <PageFrame
        head={
          <TrackerHead
            config={config}
            configs={configs}
            projectId={projectId}
            search={search}
            onEdit={() => onEdit(check.keywordCount)}
            onAddLocation={() => onAddLocation(check.keywordCount)}
            // An empty tracker's table offers the same action as its primary.
            onAdd={
              status === "ready" && allRows.length === 0
                ? undefined
                : () => setAddOpen(true)
            }
          />
        }
        band={
          <ControlBar
            config={config}
            device={device}
            onDevice={(next) =>
              // The sort column is per device, so a device switch resets it.
              onSearchChange({
                device: next,
                sort: undefined,
                order: undefined,
              })
            }
            comparePeriod={comparePeriod}
            onCompare={(compare) => onSearchChange({ compare })}
            comparing={
              resultsQuery.isPlaceholderData && resultsQuery.isFetching
            }
            run={latestRun}
            isRunning={isRunning}
            queued={queued}
            lastCheckedAt={run?.lastCheckedAt ?? null}
            loading={status !== "ready"}
            canCheck={canCheck}
            checkBusy={check.isBusy}
            onCheck={check.requestCheck}
            hasKeywords={check.keywordCount > 0}
          />
        }
        dock={
          status === "ready" && viewMode === "table" && filtered.length > 0 ? (
            <KeywordDock
              rows={filtered}
              selectedRows={selectedRows}
              onSelect={setSelected}
              onExport={(format) =>
                exportRows(selectedRows, format, "selection")
              }
              onRemove={() => setRemoveOpen(true)}
            />
          ) : null
        }
      >
        <RunNotice run={latestRun} />
        {!readOnly && (
          <TrackerNotices
            config={config}
            queued={queued}
            free={planStatus === "free"}
          />
        )}

        {status === "error" ? (
          <section className="o-panel o-thick o-cast" role="alert">
            <SectionMessage
              icon={WarningIcon}
              tone="bad"
              title="Couldn't load the rankings"
              actions={
                <button
                  type="button"
                  className="o-btn o-btn-secondary o-sm"
                  disabled={resultsQuery.isFetching}
                  onClick={() => void resultsQuery.refetch()}
                >
                  {resultsQuery.isFetching ? (
                    <Spinner size="xs" />
                  ) : (
                    <ArrowClockwiseIcon aria-hidden />
                  )}
                  Try again
                </button>
              }
            >
              {getStandardErrorMessage(
                resultsQuery.error,
                "Something went wrong. Try again in a moment.",
              )}
            </SectionMessage>
          </section>
        ) : (
          <>
            {status === "loading" ? (
              <OverviewSkeleton />
            ) : allRows.length > 0 ? (
              <OverviewPanel
                flag={
                  <CountryFlag
                    locationCode={config.locationCode}
                    className="o-flag"
                  />
                }
                config={config}
                trendOptions={trendOptions(projectId, config.id, device)}
                rows={allRows}
                device={device}
                since={since}
                costUsd={check.costEstimate?.costUsd}
                hasHistory={historyAvailable}
                queued={queued}
                onOpenKeyword={setHistoryRow}
              />
            ) : null}
            <KeywordsPanel
              config={config}
              device={device}
              devices={devices}
              since={since}
              status={status}
              allRows={allRows}
              rows={filtered}
              pageRows={view.pageRows}
              page={view.page}
              pageSize={view.pageSize}
              onPage={view.setPage}
              onPageSize={view.setPageSize}
              view={viewMode}
              onView={(next) =>
                onSearchChange({
                  view: next === "history" ? "history" : undefined,
                })
              }
              historyAvailable={historyAvailable}
              matrixCells={matrixCells ?? []}
              filters={view.filters}
              onFilters={view.setFilters}
              sort={view.sort}
              onSort={view.onSort}
              selected={view.selected}
              onSelect={setSelected}
              currentId={historyRow?.trackingKeywordId ?? null}
              onOpen={setHistoryRow}
              onSetPinned={setKeywordPinned}
              onAddKeywords={() => setAddOpen(true)}
              onExport={(format) => exportRows(filtered, format)}
              onRefreshMetrics={refreshMetrics}
              metricsRefreshing={metricsRefreshing}
              canRefreshMetrics={canCheck}
              refetchError={
                resultsQuery.isError && resultsQuery.data ? (
                  <RefetchErrorStrip
                    message={`${getStandardErrorMessage(resultsQuery.error, "Couldn't refresh the rankings.")} Showing the last loaded results.`}
                    retrying={resultsQuery.isFetching}
                    onRetry={() => void resultsQuery.refetch()}
                  />
                ) : null
              }
            />
          </>
        )}
      </PageFrame>

      <AddKeywordsDialog
        open={addOpen}
        config={config}
        projectId={projectId}
        onClose={() => setAddOpen(false)}
        onAdded={handleKeywordsAdded}
      />
      <KeywordHistoryDialog
        row={historyRow}
        config={config}
        projectId={projectId}
        onClose={() => setHistoryRow(null)}
      />
      <RemoveDialog
        open={removeOpen}
        count={selectedRows.length}
        pending={removeMutation.isPending}
        onConfirm={() =>
          removeMutation.mutate(
            selectedRows.map((row) => row.trackingKeywordId),
          )
        }
        onClose={() => setRemoveOpen(false)}
      />
      {check.dialogOpen && (
        <CheckDialog check={check} config={config} rows={allRows} />
      )}
    </>
  );
}

function trendOptions(projectId: string, configId: string, device: Device) {
  return (sinceDays: number) => ({
    queryKey: ["rankConfigTrend", projectId, configId, device, sinceDays],
    queryFn: () =>
      getRankConfigTrend({ data: { projectId, configId, device, sinceDays } }),
  });
}

function TrackerNotices({
  config,
  queued,
  free,
}: {
  config: RankTrackingConfig;
  queued: boolean;
  free: boolean;
}) {
  return (
    <>
      {free && <FreePlanNotice />}
      <ScheduledChecksNotice
        hasScheduledCheck={isScheduledRankTrackingInterval(
          config.scheduleInterval,
        )}
        queued={queued ? 1 : 0}
      />
    </>
  );
}
