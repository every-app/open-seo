import { useReadOnly } from "@/client/features/team/readOnly";
import { Tool } from "@/client/navigation/items";
import { ToolPageHead } from "@/client/navigation/ToolPageHead";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import {
  WarningIcon,
  PlayIcon,
  ChatCenteredTextIcon,
  PlusIcon,
} from "@phosphor-icons/react";
import { GetCreditsButton } from "@/client/features/billing/InsufficientCreditsError";
import {
  JobMeter,
  Notice,
  PageFrame,
  Panel,
  SectionMessage,
} from "@/client/components/optic";
import {
  AI_ENGINE_LABELS,
  aiCheckDuration,
  type AiRun,
  type AiTrackerState,
} from "@/shared/ai-visibility";
import { scheduleLabel } from "@/shared/rank-tracking";

import { AiQueryError, aiDate, isRunPending } from "./shared";

export const DESCRIPTION =
  "See how often AI answers name and cite your business, and who they name instead.";

/** "ChatGPT and Gemini", "ChatGPT, Gemini and Perplexity". */
export function engineList(state: AiTrackerState) {
  const names = state.engines.map((engine) => AI_ENGINE_LABELS[engine]);
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
    : (names[0] ?? "AI models");
}

/**
 * "Run now", or while a run collects, its progress in the button's place: the
 * run's one progress sign.
 */
export function RunNowAction({
  run,
  disabled,
  onRun,
}: {
  run: AiRun | null;
  disabled: boolean;
  onRun: () => void;
}) {
  if (run && isRunPending(run))
    return (
      <JobMeter
        label="Collecting answers"
        done={run.completed + run.failed}
        total={run.expected}
        unit="answers"
      />
    );
  return (
    <button
      type="button"
      className="o-btn o-btn-primary"
      disabled={disabled}
      onClick={onRun}
    >
      <PlayIcon aria-hidden />
      Run now
    </button>
  );
}

/** Under the title: the schedule and the last update, or a run's progress. */
export function StatusLine({
  run,
  tracker,
}: {
  run: AiRun | null;
  tracker: AiTrackerState["tracker"];
}) {
  // While a run collects, the head's meter shows its progress; this line
  // only says when the answers should be in.
  if (run && isRunPending(run)) {
    return (
      <span className="av-status" role="status">
        <span>Collecting answers</span>
        {run.trigger !== "scheduled" && isHostedClientAuthMode() ? (
          <span className="av-status-dim av-then">
            usually takes {aiCheckDuration(run.expected)}
          </span>
        ) : null}
      </span>
    );
  }
  // A schedule whose time has passed is about to run; don't word it as future.
  const runDue =
    tracker?.nextCheckAt != null &&
    Date.parse(tracker.nextCheckAt) < Date.now();
  return (
    <span className="av-status">
      <span
        className="av-sched"
        data-on={tracker?.enabled ? "" : undefined}
        aria-hidden
      />
      <span>
        {tracker?.enabled
          ? `${scheduleLabel(tracker.scheduleInterval)} tracking`
          : "Not scheduled"}
      </span>
      {tracker?.enabled ? (
        <span className="av-status-dim av-then">
          {runDue ? "Run due" : `Next run ${aiDate(tracker.nextCheckAt)}`}
        </span>
      ) : null}
      {run ? (
        <span className="av-status-dim av-then">
          {run.status === "failed" ? "Last check" : "Updated"}{" "}
          {aiDate(run.completedAt ?? run.createdAt)}
        </span>
      ) : null}
    </span>
  );
}

export function TrackingSkeleton() {
  return (
    <PageFrame
      head={<ToolPageHead tool={Tool.AiVisibility} description={DESCRIPTION} />}
    >
      <section
        className="o-panel o-thick o-cast o-overview av-overview"
        aria-busy
      >
        <div className="o-ov-main">
          <div className="o-ov-top">
            <div className="o-ov-head">
              <span className="o-ghost" style={{ width: 160, height: 14 }} />
            </div>
            <div className="o-metrics">
              {[64, 56, 72, 60].map((width, index) => (
                <div key={index} className="o-metric">
                  <span className="o-ghost" style={{ width: 84, height: 6 }} />
                  <span
                    className="o-ghost"
                    style={{ width, height: 14, marginTop: 14 }}
                  />
                </div>
              ))}
            </div>
          </div>
          <div className="o-trend-wrap">
            <div className="o-sub-head">
              <span className="o-ghost" style={{ width: 140 }} />
            </div>
            <div className="av-chart av-chart-wait">
              <span className="o-ghost" />
            </div>
          </div>
        </div>
        <div className="av-models" />
      </section>
      <section className="o-panel o-thick o-cast" aria-hidden>
        <header className="o-res-head">
          <span className="o-ghost" style={{ width: 260, height: 14 }} />
        </header>
        <div className="o-tbl o-skeleton">
          {[62, 48, 70, 40, 56, 66].map((width, index) => (
            <div key={index} className="o-row">
              <span className="o-cell">
                <span className="o-ghost" style={{ width: `${width}%` }} />
              </span>
            </div>
          ))}
        </div>
      </section>
    </PageFrame>
  );
}

export function TrackingStart({ onAdd }: { onAdd: () => void }) {
  const readOnly = useReadOnly();
  return (
    <Panel>
      <SectionMessage
        icon={ChatCenteredTextIcon}
        title={
          readOnly
            ? "No tracked prompts yet"
            : "Add the questions your customers ask AI"
        }
        actions={
          !readOnly && (
            <button
              type="button"
              className="o-btn o-btn-primary"
              onClick={onAdd}
            >
              <PlusIcon aria-hidden />
              Add prompts
            </button>
          )
        }
      >
        {!readOnly && "We run them on a schedule."}
      </SectionMessage>
    </Panel>
  );
}

export function NoAnswers({
  state,
  count,
}: {
  state: AiTrackerState;
  count: number;
}) {
  const readOnly = useReadOnly();
  return (
    <Panel>
      <SectionMessage icon={ChatCenteredTextIcon} title="No answers yet">
        {readOnly ? (
          "Answers will appear here after the first check."
        ) : (
          <>
            Use Run now to ask {engineList(state)} your {count}{" "}
            {count === 1 ? "prompt" : "prompts"} and see which answers name or
            cite you. Tracking settings can run them on a schedule.
          </>
        )}
      </SectionMessage>
    </Panel>
  );
}

export function RunFailureNotice({ run }: { run: AiRun }) {
  const notice = run.failureNotice;
  if (!notice) return null;
  return (
    <Notice icon={WarningIcon} tone="warn" title={notice.title}>
      {notice.detail}
    </Notice>
  );
}

export function RunNotices({
  run,
  error,
  skipReason,
}: {
  run: AiRun | null;
  error: unknown;
  /** Why the last scheduled run was skipped; stale while a run collects. */
  skipReason: string | null;
}) {
  const readOnly = useReadOnly();
  return (
    <>
      {error ? (
        <div className="av-gap-top">
          <AiQueryError error={error} />
        </div>
      ) : null}
      {run && <RunFailureNotice run={run} />}
      {skipReason ? (
        <Notice
          icon={WarningIcon}
          tone="warn"
          title={
            skipReason === "INSUFFICIENT_CREDITS"
              ? "A check couldn't start."
              : "The scheduled check couldn't start."
          }
          action={
            !readOnly && skipReason === "INSUFFICIENT_CREDITS" ? (
              <GetCreditsButton />
            ) : null
          }
        >
          {skipReason === "INSUFFICIENT_CREDITS"
            ? "There weren't enough credits."
            : skipReason}
        </Notice>
      ) : null}
    </>
  );
}
