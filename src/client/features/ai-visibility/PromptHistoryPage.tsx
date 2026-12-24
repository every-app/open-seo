import { useReadOnly } from "@/client/features/team/readOnly";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PageFrame, PageHead, Panel } from "@/client/components/optic";
import type { AiPrompt, AiRun } from "@/shared/ai-visibility";
import { PromptAnalysis } from "./PromptAnalysis";
import { RunNowAction, RunFailureNotice } from "./TrackingParts";
import { prefetchRunNowCost, TrackingCostReview } from "./TrackingCostReview";
import {
  AiLoadFailed,
  AiQueryError,
  aiPromptHistoryQueryOptions,
  aiVisibilityKey,
  isRunPending,
  useAiRunProgress,
  useAiVisibilityTracker,
} from "./shared";

/** One tracked prompt: every answer it got, by AI model and run. */
export function PromptHistoryPage({
  projectId,
  promptId,
}: {
  projectId: string;
  promptId: string;
}) {
  const queryClient = useQueryClient();
  const trackerQuery = useAiVisibilityTracker(projectId);
  const [checking, setChecking] = useState(false);
  const [startedRun, setStartedRun] = useState<AiRun | null>(null);
  const progress = useAiRunProgress(
    projectId,
    trackerQuery.data?.recentRuns.find((run) => run.id === startedRun?.id) ??
      startedRun,
  );
  const history = useQuery(aiPromptHistoryQueryOptions(projectId, promptId));
  const state = trackerQuery.data;
  const prompt = state?.prompts.find((item) => item.id === promptId);
  const latestRun = history.data?.historyRuns.find((run) =>
    history.data?.rows.some((row) => row.runId === run.id),
  );
  const retainedPrompt = history.data?.rows.find(
    (row) => row.runId === latestRun?.id,
  )?.prompt;
  const busy = isRunPending(progress.run);
  const tracker = useReadOnly() ? null : state?.tracker;
  // Price this prompt's Run now on load, so the dialog opens on a price.
  useEffect(() => {
    if (tracker)
      prefetchRunNowCost(queryClient, projectId, tracker, [promptId]);
  }, [queryClient, projectId, promptId, tracker]);
  const canRun = Boolean(
    tracker && prompt && !prompt.archived && !prompt.paused,
  );
  const runEnabled = canRun && Boolean(state?.providerConfigured) && !busy;
  const title = prompt?.text ?? retainedPrompt;
  const finishedRun = busy ? null : progress.run;
  // Only a state worth flagging: untracked, branded, paused, or a run's end.
  const showMeta =
    (state && !prompt) ||
    prompt?.branded ||
    prompt?.paused ||
    Boolean(finishedRun && !finishedRun.failureNotice);

  return (
    <>
      <PageFrame
        head={
          <PageHead
            parent={
              <Link
                className="o-crumb-link"
                to="/p/$projectId/ai-visibility"
                params={{ projectId }}
              >
                Prompt Tracking
              </Link>
            }
            title={
              title ? (
                <span data-ph-mask title={title}>
                  {title}
                </span>
              ) : (
                <span className="o-ghost av-ghost-title" />
              )
            }
            description={
              showMeta ? (
                <span className="av-pmeta">
                  <PromptMeta prompt={prompt} />
                  {finishedRun && !finishedRun.failureNotice ? (
                    <RunLine run={finishedRun} />
                  ) : null}
                </span>
              ) : null
            }
            actions={
              canRun || busy ? (
                <RunNowAction
                  run={progress.run}
                  disabled={!runEnabled}
                  onRun={() => setChecking(true)}
                />
              ) : null
            }
          />
        }
      >
        {trackerQuery.error ? (
          <Panel>
            <div className="av-strip-only">
              <AiQueryError
                error={trackerQuery.error}
                retry={() => void trackerQuery.refetch()}
                retrying={trackerQuery.isFetching}
              />
            </div>
          </Panel>
        ) : null}
        {finishedRun ? <RunFailureNotice run={finishedRun} /> : null}
        {progress.error ? (
          <Panel>
            <div className="av-strip-only">
              <AiQueryError error={progress.error} />
            </div>
          </Panel>
        ) : null}
        {history.isPending ? (
          <HistorySkeleton />
        ) : history.isError ? (
          <Panel>
            <AiLoadFailed
              title="This prompt's answers didn't load"
              error={history.error}
              retry={() => void history.refetch()}
              retrying={history.isFetching}
            />
          </Panel>
        ) : (
          <PromptAnalysis
            key={`${promptId}:${startedRun?.id ?? ""}`}
            projectId={projectId}
            prompt={prompt}
            history={history.data}
            canRun={canRun}
          />
        )}
      </PageFrame>
      {checking && tracker && (
        <TrackingCostReview
          projectId={projectId}
          tracker={tracker}
          mode="check"
          promptIds={[promptId]}
          onClose={() => setChecking(false)}
          onStarted={(run) => {
            setChecking(false);
            setStartedRun(run);
            void queryClient.invalidateQueries({
              queryKey: aiVisibilityKey(projectId),
            });
          }}
        />
      )}
    </>
  );
}

function PromptMeta({ prompt }: { prompt: AiPrompt | undefined }) {
  if (!prompt) return <span className="av-status-dim">No longer tracked</span>;
  return (
    <>
      {prompt.branded ? <span className="av-pill">Branded</span> : null}
      {prompt.paused ? <span className="av-pill">Paused</span> : null}
    </>
  );
}

/** How a run started from this page ended. While it runs, the head's meter
 *  is its progress. */
function RunLine({ run }: { run: AiRun }) {
  return (
    <span className="av-status" role="status">
      <span className="av-status-dim">
        Run {run.status === "failed" ? "failed" : "finished"} · {run.completed}{" "}
        of {run.expected} answers collected
        {run.failed ? `, ${run.failed} failed` : ""}
      </span>
    </span>
  );
}

function HistorySkeleton() {
  return (
    <>
      <section
        className="o-panel o-thick o-cast av-psum"
        data-empty=""
        aria-busy
      >
        <div className="av-psum-top">
          <div className="o-ov-head">
            <span className="o-ghost" style={{ width: 300, height: 14 }} />
          </div>
          <div className="o-metrics">
            {[56, 48, 40, 48].map((width, index) => (
              <div key={index} className="o-metric">
                <span className="o-ghost" style={{ width: 72, height: 6 }} />
                <span
                  className="o-ghost"
                  style={{ width, height: 14, marginTop: 14 }}
                />
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="o-panel o-thick o-cast" aria-hidden>
        <div className="av-answers-top">
          <span className="o-ghost" style={{ width: 220, height: 14 }} />
        </div>
        <div className="av-answer">
          {[92, 84, 96, 60].map((width, index) => (
            <span
              key={index}
              className="o-ghost av-ghost-line"
              style={{ width: `${width}%` }}
            />
          ))}
        </div>
      </section>
    </>
  );
}
