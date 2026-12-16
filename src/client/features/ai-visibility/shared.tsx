import { useEffect, useRef } from "react";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { WarningIcon, ArrowClockwiseIcon } from "@phosphor-icons/react";
import {
  Spinner as OpticSpinner,
  SkeletonRows,
} from "@/client/components/optic";
import { GetCreditsButton } from "@/client/features/billing/InsufficientCreditsError";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import {
  getAiResearchSetup,
  getAiVisibilityRun,
  getAiVisibilityTracker,
  getAiVisibilityTrend,
  getAiVisibilityResults,
  listAiResearchKeywords,
} from "@/serverFunctions/ai-visibility";
import {
  aiMoney,
  type AiCostEstimate,
  type AiRun,
  type AiTrackerState,
} from "@/shared/ai-visibility";

export const aiVisibilityKey = (projectId: string) => [
  "aiVisibility",
  projectId,
];

export const isRunPending = (run: AiRun | null | undefined) =>
  run?.status === "running" || run?.status === "queued";

export const aiTrackerQueryOptions = (projectId: string) =>
  queryOptions({
    queryKey: [...aiVisibilityKey(projectId), "tracker"],
    queryFn: async ({ client, queryKey }) => {
      const before = client.getQueryData<AiTrackerState>(queryKey);
      const state = await getAiVisibilityTracker({ data: { projectId } });
      // Answers, trend and sources read while a run was collecting are
      // incomplete, wherever they were read (a hover preload, another tab), so
      // refresh them at completion and when late answers arrive.
      const finished = state.recentRuns.some(
        (run) =>
          !isRunPending(run) &&
          before?.recentRuns.some(
            (prior) =>
              prior.id === run.id &&
              (isRunPending(prior) || prior.completed !== run.completed),
          ),
      );
      if (finished) {
        void client.invalidateQueries({
          queryKey: [...aiVisibilityKey(projectId), "results"],
        });
        void client.invalidateQueries({
          queryKey: [...aiVisibilityKey(projectId), "sources"],
        });
      }
      return state;
    },
    // Fresh enough that a page mounting right after its loader read it, or
    // after a hover preload, does not read it again.
    staleTime: 10_000,
  });

export const aiResearchSetupQueryOptions = (projectId: string) =>
  queryOptions({
    queryKey: [...aiVisibilityKey(projectId), "researchSetup"],
    queryFn: () => getAiResearchSetup({ data: { projectId } }),
    refetchInterval: (query) =>
      query.state.data?.status === "running" ? 3000 : false,
  });

export const aiResearchKeywordsQueryOptions = (projectId: string) =>
  queryOptions({
    queryKey: [...aiVisibilityKey(projectId), "researchKeywords"],
    queryFn: () => listAiResearchKeywords({ data: { projectId } }),
  });

type AiTrendDays = 7 | 28 | 90;

/** Long enough to show a trend on a weekly schedule. */
export const DEFAULT_AI_TREND_DAYS: AiTrendDays = 28;

export const aiTrendQueryOptions = (projectId: string, days: AiTrendDays) =>
  queryOptions({
    queryKey: [...aiVisibilityKey(projectId), "results", "trend", days],
    queryFn: () => getAiVisibilityTrend({ data: { projectId, days } }),
  });

/** Every answer in a run, so each prompt can show its per-engine result. */
export const aiRunResultsQueryOptions = (
  projectId: string,
  runId: string | undefined,
) =>
  queryOptions({
    queryKey: [...aiVisibilityKey(projectId), "results", "all", runId],
    queryFn: async () => {
      const result = await getAiVisibilityResults({
        data: { projectId, runId, branded: "all" },
      });
      return result.rows;
    },
    enabled: Boolean(runId),
  });

export const aiPromptHistoryQueryOptions = (
  projectId: string,
  promptId: string,
) =>
  queryOptions({
    queryKey: [...aiVisibilityKey(projectId), "results", "history", promptId],
    // Read every answer of the latest 50 runs so engine ordering cannot hide
    // a newer execution from the selector.
    queryFn: () =>
      getAiVisibilityResults({
        data: { projectId, promptId, includeHistory: true, branded: "all" },
      }),
  });

export function useAiVisibilityTracker(projectId: string) {
  return useQuery(aiTrackerQueryOptions(projectId));
}

export function useAiRunProgress(projectId: string, initialRun: AiRun | null) {
  const queryClient = useQueryClient();
  const runId = initialRun?.id;
  const query = useQuery({
    queryKey: [...aiVisibilityKey(projectId), "run", runId],
    queryFn: () => getAiVisibilityRun({ data: { projectId, runId: runId! } }),
    enabled: Boolean(runId),
    initialData: initialRun ?? undefined,
    // Late answers can change a partial or failed run after the tracker refreshes.
    staleTime: (current) => (isRunPending(current.state.data) ? 0 : Infinity),
    refetchInterval: (current) => {
      const run = current.state.data;
      return run && isRunPending(run)
        ? Math.max(4, run.pollAfterSeconds) * 1000
        : false;
    },
  });
  const run =
    initialRun && !isRunPending(initialRun)
      ? initialRun
      : (query.data ?? initialRun);
  const previous = useRef(run);
  // Refresh what an unfinished run writes as its answers arrive. Once it
  // finishes, re-read the tracker, which sees the finish and refreshes the
  // answers itself. Polls that bring nothing new keep the same run object, and
  // a run that was already finished when the page opened changes nothing, so
  // neither reads anything again.
  useEffect(() => {
    const before = previous.current;
    previous.current = run;
    if (run === before || run?.id !== before?.id || !isRunPending(before))
      return;
    if (!isRunPending(run)) {
      void queryClient.invalidateQueries({
        queryKey: [...aiVisibilityKey(projectId), "tracker"],
      });
      return;
    }
    void queryClient.invalidateQueries({
      queryKey: [...aiVisibilityKey(projectId), "results"],
    });
    void queryClient.invalidateQueries({
      queryKey: [...aiVisibilityKey(projectId), "sources"],
    });
  }, [projectId, queryClient, run]);
  return { run, error: query.error };
}

/**
 * A failed load or save, as a strip with a retry. Out of credits, a retry
 * can't succeed, so it offers credits instead.
 */
export function AiQueryError({
  error,
  retry,
  retrying = false,
}: {
  error: unknown;
  retry?: () => void;
  retrying?: boolean;
}) {
  const outOfCredits = getErrorCode(error) === "INSUFFICIENT_CREDITS";
  return (
    <div className="o-error-strip av-error" role="alert">
      <WarningIcon aria-hidden />
      <span>
        {outOfCredits
          ? "You're out of credits."
          : getStandardErrorMessage(
              error,
              "Could not load AI visibility. Please try again.",
            )}
      </span>
      {outOfCredits ? (
        <GetCreditsButton />
      ) : retry ? (
        <button
          type="button"
          className="o-btn o-btn-secondary o-sm"
          disabled={retrying}
          onClick={retry}
        >
          {retrying ? (
            <OpticSpinner size="xs" />
          ) : (
            <ArrowClockwiseIcon aria-hidden />
          )}
          Try again
        </button>
      ) : null}
    </div>
  );
}

/** A page or panel that couldn't load at all: icon, title, reason, retry. */
export function AiLoadFailed({
  title,
  error,
  retry,
  retrying = false,
}: {
  title: string;
  error: unknown;
  retry: () => void;
  retrying?: boolean;
}) {
  if (getErrorCode(error) === "INSUFFICIENT_CREDITS")
    return (
      <div className="o-msg" role="alert">
        <span className="o-ic o-warn">
          <WarningIcon aria-hidden />
        </span>
        <h3>You're out of credits</h3>
        <div className="o-actions">
          <GetCreditsButton />
        </div>
      </div>
    );
  return (
    <div className="o-msg" role="alert">
      <span className="o-ic o-bad">
        <WarningIcon aria-hidden />
      </span>
      <h3>{title}</h3>
      <p>
        {getStandardErrorMessage(
          error,
          "Could not load AI visibility. Please try again.",
        )}
      </p>
      <div className="o-actions">
        <button
          type="button"
          className="o-btn o-btn-secondary o-sm"
          disabled={retrying}
          onClick={retry}
        >
          {retrying ? (
            <OpticSpinner size="xs" />
          ) : (
            <ArrowClockwiseIcon aria-hidden />
          )}
          Try again
        </button>
      </div>
    </div>
  );
}

export function AiLoading({ label = "Loading" }: { label?: string }) {
  return <SkeletonRows label={label} rows={3} />;
}

const dateTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const dateTimeYear = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const day = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

/** "Nov 29, 9:22 AM", with the year when it isn't this year. */
export function aiDate(value: string | null) {
  if (!value) return "–";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return date.getFullYear() === new Date().getFullYear()
    ? dateTime.format(date)
    : dateTimeYear.format(date);
}

/** "Nov 29" */
export function aiDay(value: string | number) {
  return day.format(new Date(value));
}

export function ScheduledCheckCost({
  estimate,
  startWeekly,
}: {
  estimate: AiCostEstimate;
  startWeekly?: boolean;
}) {
  return (
    <div className="av-review-box space-y-1">
      <p>
        Each scheduled check collects <strong>{estimate.observations}</strong>{" "}
        {estimate.observations === 1 ? "answer" : "answers"} for up to{" "}
        <strong>{aiMoney(estimate.costUsd)}</strong>.
      </p>
      <p>
        The monthly estimate of{" "}
        <strong>{aiMoney(estimate.monthlyCostUsd)}</strong> assumes{" "}
        {estimate.checksPerMonth} {estimate.scheduleInterval}{" "}
        {estimate.checksPerMonth === 1 ? "check" : "checks"}.
      </p>
      {startWeekly && estimate.baselineCostUsd != null && (
        <p>
          Starting weekly tracking also runs a live check now for{" "}
          <strong>{aiMoney(estimate.baselineCostUsd)}</strong>.
        </p>
      )}
    </div>
  );
}
