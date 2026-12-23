import { Tool } from "@/client/navigation/items";
import { ToolPageHead } from "@/client/navigation/ToolPageHead";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChatCenteredTextIcon,
  PlusIcon,
  SlidersHorizontalIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { PageFrame, Panel, SectionMessage } from "@/client/components/optic";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import {
  saveAiVisibilityTracker,
  setAiVisibilitySchedule,
} from "@/serverFunctions/ai-visibility";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  aiBrandLabel,
  type AiPrompt,
  type AiRun,
  type AiTrackerState,
} from "@/shared/ai-visibility";
import type { AiTrackerPatch } from "@/types/schemas/ai-visibility";
import type { ProjectMarket } from "@/client/features/projects/types";
import { DEFAULT_LOCATION_CODE } from "@/shared/keyword-locations";
import { CompetitorsView } from "./CompetitorsView";
import { CitationsView } from "./CitationsView";
import { PromptsView } from "./PromptsView";
import { ViewSwitch, type PromptTrackingTab } from "./PromptTrackingTabs";
import { TrackerEditor, TrackerEditorMode } from "./TrackerEditor";
import { prefetchRunNowCost, TrackingCostReview } from "./TrackingCostReview";
import { shareOfVoice } from "@/shared/ai-visibility-results";
import { TrackingOverview } from "./TrackingOverview";
import { VisibilityExport } from "./VisibilityExport";
import {
  DESCRIPTION,
  engineList,
  RunNotices,
  RunNowAction,
  StatusLine,
  TrackingSkeleton,
} from "./TrackingParts";
import { TrackingScheduleSummary } from "./TrackingScheduleSummary";
import { PromptEditor, TrackerPatchReview } from "./TrackerPatchReview";
import {
  AiLoadFailed,
  aiRunResultsQueryOptions,
  aiTrendQueryOptions,
  aiVisibilityKey,
  isRunPending,
  useAiRunProgress,
  useAiVisibilityTracker,
} from "./shared";

export function PromptTrackingPage({
  projectId,
  tab,
}: {
  projectId: string;
  tab: PromptTrackingTab;
}) {
  const query = useAiVisibilityTracker(projectId);
  const projects = useQuery(projectsQueryOptions());
  const project = projects.data?.find((item) => item.id === projectId);
  // Brand details always come from the shared project.
  const failed = query.isError ? query : projects.isError ? projects : null;
  if (failed)
    return (
      <PageFrame
        head={
          <ToolPageHead tool={Tool.AiVisibility} description={DESCRIPTION} />
        }
      >
        <Panel>
          <AiLoadFailed
            title="Prompt Tracking didn't load"
            error={failed.error}
            retry={() => void failed.refetch()}
            retrying={failed.isFetching}
          />
        </Panel>
      </PageFrame>
    );
  if (!query.data || projects.isPending) return <TrackingSkeleton />;
  return (
    <PromptTrackingContent
      projectId={projectId}
      tab={tab}
      state={query.data}
      defaultMarket={{
        locationCode: project?.locationCode ?? DEFAULT_LOCATION_CODE,
        languageCode: project?.languageCode ?? "en",
      }}
    />
  );
}

function PromptTrackingContent({
  projectId,
  tab,
  state,
  defaultMarket,
}: {
  projectId: string;
  tab: PromptTrackingTab;
  state: AiTrackerState;
  defaultMarket: ProjectMarket;
}) {
  const queryClient = useQueryClient();
  const [editorMode, setEditorMode] = useState<TrackerEditorMode | null>(null);
  const [managingTracking, setManagingTracking] = useState(false);
  const [selectedRun, setSelectedRun] = useState<AiRun | null>(null);
  const [costMode, setCostMode] = useState<"check" | "schedule" | null>(null);
  const [editingPrompt, setEditingPrompt] = useState<AiPrompt | null>(null);
  const [change, setChange] = useState<AiTrackerPatch | null>(null);
  // A run started here shows at once, before the tracker refetch lists it.
  // Once listed, the newest run wins, so a later scheduled run takes over.
  const currentRun =
    (selectedRun && !state.recentRuns.some((run) => run.id === selectedRun.id)
      ? selectedRun
      : state.recentRuns[0]) ?? null;
  const progress = useAiRunProgress(projectId, currentRun);
  const results = useQuery(aiRunResultsQueryOptions(projectId, currentRun?.id));
  const metricsRunId = state.previousMetricsRunId ?? currentRun?.id;
  const metrics = useQuery(aiRunResultsQueryOptions(projectId, metricsRunId));
  const tracker = state.tracker;
  const ownBrand = state.brands.find((brand) => brand.own);
  const activePrompts = state.prompts.filter(
    (prompt) => !prompt.archived && !prompt.paused,
  );
  const saved = (next: AiTrackerState, run?: AiRun, closeEditor = true) => {
    queryClient.setQueryData([...aiVisibilityKey(projectId), "tracker"], next);
    void queryClient.invalidateQueries({
      queryKey: aiVisibilityKey(projectId),
    });
    if (closeEditor) setEditorMode(null);
    setEditingPrompt(null);
    setChange(null);
    if (run) setSelectedRun(run);
    toast.success(run ? "Run started" : "Prompt tracking saved");
  };
  const pauseSchedule = useMutation({
    mutationFn: () =>
      setAiVisibilitySchedule({
        data: { projectId, enabled: false },
      }),
    onSuccess: (result) => {
      saved(result.state);
      setManagingTracking(false);
      toast.success("Tracking paused");
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });
  const reduceTracking = useMutation({
    mutationFn: (patch: AiTrackerPatch) =>
      saveAiVisibilityTracker({ data: { projectId, ...patch } }),
    onSuccess: (result) => saved(result.state),
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });
  const liveRun = progress.run;
  const busy = isRunPending(liveRun);
  // Price Run now on load and again when the active prompts or engines
  // change, so the dialog opens on the current price.
  const engines = state.engines.join();
  useEffect(() => {
    if (tracker) prefetchRunNowCost(queryClient, projectId, tracker);
  }, [queryClient, projectId, tracker, activePrompts.length, engines]);
  const schedule = tracker && (
    <TrackingScheduleSummary
      tracker={tracker}
      canSchedule={
        state.providerConfigured &&
        !busy &&
        (tracker.enabled || activePrompts.length > 0)
      }
      pausePending={pauseSchedule.isPending}
      onPause={() => pauseSchedule.mutate()}
      onSchedule={() => {
        setEditorMode(null);
        setManagingTracking(false);
        setCostMode("schedule");
      }}
    />
  );

  const share = metrics.isLoading
    ? undefined
    : shareOfVoice(metrics.data, state);
  const views = (
    <ViewSwitch
      projectId={projectId}
      tab={tab}
      counts={{
        prompts: state.prompts.filter((prompt) => !prompt.archived).length,
        competitors: state.brands.filter((brand) => !brand.own).length,
      }}
    />
  );

  return (
    <>
      <PageFrame
        head={
          <ToolPageHead
            tool={Tool.AiVisibility}
            description={
              state.configured ? (
                <StatusLine run={liveRun} tracker={tracker} />
              ) : (
                DESCRIPTION
              )
            }
            actions={
              state.configured ? (
                <>
                  <button
                    type="button"
                    className="o-btn o-btn-quiet"
                    onClick={() => setEditorMode(TrackerEditorMode.Settings)}
                  >
                    <SlidersHorizontalIcon aria-hidden />
                    Tracking settings
                  </button>
                  <RunNowAction
                    run={liveRun}
                    disabled={
                      !state.providerConfigured || activePrompts.length === 0
                    }
                    onRun={() => setCostMode("check")}
                  />
                </>
              ) : null
            }
          />
        }
      >
        {!state.configured ? (
          <Panel>
            <SectionMessage
              icon={ChatCenteredTextIcon}
              title="Add the questions your customers ask AI"
              actions={
                <button
                  type="button"
                  className="o-btn o-btn-primary"
                  onClick={() => setEditorMode(TrackerEditorMode.Prompts)}
                >
                  <PlusIcon aria-hidden />
                  Add prompts
                </button>
              }
            >
              We run them on a schedule.
            </SectionMessage>
          </Panel>
        ) : (
          <>
            <RunNotices
              run={liveRun}
              error={progress.error}
              skipReason={busy ? null : (tracker?.lastSkipReason ?? null)}
            />
            {!liveRun && !tracker?.lastSkipReason && (
              <Panel>
                <SectionMessage
                  icon={ChatCenteredTextIcon}
                  title="No answers yet"
                >
                  Use Run now to ask {engineList(state)} your{" "}
                  {activePrompts.length}{" "}
                  {activePrompts.length === 1 ? "prompt" : "prompts"} and see
                  which answers name or cite you. Tracking settings can run them
                  on a schedule.
                </SectionMessage>
              </Panel>
            )}
            {liveRun && (
              <TrackingOverview
                trendOptions={(days) => aiTrendQueryOptions(projectId, days)}
                brand={ownBrand ? aiBrandLabel(ownBrand) : "Your brand"}
                collecting={busy}
                share={share}
                renderExport={(trend) => (
                  <VisibilityExport
                    projectId={projectId}
                    brand={ownBrand}
                    trend={trend}
                  />
                )}
              />
            )}
            {tab === "prompts" && (
              <PromptsView
                key={currentRun?.id ?? "new"}
                projectId={projectId}
                state={state}
                currentRun={currentRun}
                results={results}
                metrics={metrics}
                collecting={busy}
                views={views}
                onSetup={() => setEditorMode(TrackerEditorMode.Prompts)}
                onEdit={setEditingPrompt}
                onReduce={(patch) => reduceTracking.mutate(patch)}
                onReview={setChange}
                reducePending={reduceTracking.isPending}
              />
            )}
            {tab === "competitors" && (
              <CompetitorsView
                projectId={projectId}
                state={state}
                runId={metricsRunId}
                rows={metrics.data}
                loading={metrics.isLoading}
                error={metrics.error}
                retry={() => void metrics.refetch()}
                collecting={busy}
                views={views}
              />
            )}
            {tab === "citations" && (
              <CitationsView
                key={metricsRunId ?? "new"}
                projectId={projectId}
                state={state}
                runId={metricsRunId}
                collecting={busy}
                views={views}
              />
            )}
          </>
        )}
      </PageFrame>
      {editorMode && (
        <TrackerEditor
          projectId={projectId}
          state={state}
          defaultMarket={defaultMarket}
          mode={editorMode}
          open={!managingTracking}
          schedule={schedule}
          onManageTracking={() => setManagingTracking(true)}
          onClose={() => setEditorMode(null)}
          onSaved={saved}
        />
      )}
      {managingTracking && (
        <TrackerEditor
          projectId={projectId}
          state={state}
          defaultMarket={defaultMarket}
          mode={TrackerEditorMode.Settings}
          schedule={schedule}
          onClose={() => setManagingTracking(false)}
          onSaved={(next, run) => {
            saved(next, run, false);
            setManagingTracking(false);
          }}
        />
      )}
      {costMode && tracker && (
        <TrackingCostReview
          projectId={projectId}
          tracker={tracker}
          mode={costMode}
          onClose={() => setCostMode(null)}
          onStarted={(run) => {
            setCostMode(null);
            setSelectedRun(run);
            void queryClient.invalidateQueries({
              queryKey: aiVisibilityKey(projectId),
            });
            toast.success(
              run
                ? "Run started"
                : tracker.enabled
                  ? "Tracking schedule saved"
                  : "Tracking scheduled",
            );
          }}
        />
      )}
      {editingPrompt && (
        <PromptEditor
          prompt={editingPrompt}
          state={state}
          pending={reduceTracking.isPending}
          onClose={() => setEditingPrompt(null)}
          onReview={(patch) => {
            setEditingPrompt(null);
            setChange(patch);
          }}
          onMove={(patch) => reduceTracking.mutate(patch)}
        />
      )}
      {change && (
        <TrackerPatchReview
          projectId={projectId}
          state={state}
          patch={change}
          onClose={() => setChange(null)}
          onSaved={saved}
        />
      )}
    </>
  );
}
