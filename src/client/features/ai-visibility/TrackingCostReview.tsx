import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { useState } from "react";
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  type QueryClient,
} from "@tanstack/react-query";
import { Btn, GlassDialog } from "@/client/components/optic";
import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@/client/components/ui/field";
import {
  estimateAiVisibilityCost,
  runAiVisibilityCheck,
  setAiVisibilitySchedule,
} from "@/serverFunctions/ai-visibility";
import {
  aiFirstCheckDuration,
  aiMoney,
  aiLiveRunDuration,
  type AiRun,
  type AiScheduleInterval,
  type AiTracker,
} from "@/shared/ai-visibility";
import { ScheduleField } from "@/client/features/rank-tracking/ScheduleField";
import {
  localScheduleTimeFrom,
  randomScheduleDate,
  withBrowserTimeZone,
} from "@/client/features/rank-tracking/scheduleTime";
import { AiLoading, AiQueryError, aiVisibilityKey } from "./shared";

const costEstimateQueryOptions = ({
  projectId,
  mode,
  scheduleInterval,
  promptIds,
}: {
  projectId: string;
  mode: "check" | "schedule";
  scheduleInterval: AiScheduleInterval;
  promptIds?: string[];
}) =>
  queryOptions({
    queryKey: [
      ...aiVisibilityKey(projectId),
      "estimate",
      mode,
      scheduleInterval,
      promptIds,
    ],
    queryFn: () =>
      estimateAiVisibilityCost({
        data: {
          projectId,
          promptIds,
          scheduleInterval: mode === "schedule" ? scheduleInterval : undefined,
        },
      }),
    // Price the tracker as it is now each time the dialog opens, showing the
    // price the page preloaded while that runs.
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

/** Starts pricing a run before Run now is clicked, so the dialog opens on a price. */
export function prefetchRunNowCost(
  queryClient: QueryClient,
  projectId: string,
  tracker: AiTracker,
  promptIds?: string[],
) {
  void queryClient.prefetchQuery(
    costEstimateQueryOptions({
      projectId,
      mode: "check",
      scheduleInterval: tracker.scheduleInterval,
      promptIds,
    }),
  );
}

export function TrackingCostReview({
  projectId,
  tracker,
  mode,
  promptIds,
  onClose,
  onStarted,
}: {
  projectId: string;
  tracker: AiTracker;
  mode: "check" | "schedule";
  promptIds?: string[];
  onClose: () => void;
  onStarted: (run: AiRun | null) => void;
}) {
  const [scheduleInterval, setScheduleInterval] = useState<AiScheduleInterval>(
    tracker.scheduleInterval,
  );
  // Shown and edited in the browser's timezone; the server converts it to UTC.
  const [scheduleTime, setScheduleTime] = useState(() =>
    localScheduleTimeFrom(
      tracker.enabled && tracker.nextCheckAt
        ? new Date(tracker.nextCheckAt)
        : randomScheduleDate(),
    ),
  );
  const [scheduleTimeEdited, setScheduleTimeEdited] = useState(false);
  const estimate = useQuery({
    ...costEstimateQueryOptions({
      projectId,
      mode,
      scheduleInterval,
      promptIds,
    }),
    placeholderData: keepPreviousData,
  });
  const cost = estimate.data;
  // Run now collects live answers; scheduled runs use the cheaper queue.
  const runCostUsd =
    (mode === "check" ? cost?.runNowCostUsd : cost?.costUsd) ?? 0;
  const start = useMutation({
    mutationFn: async () => {
      if (!cost) throw new Error("Review the estimate before starting.");
      if (mode === "schedule") {
        const result = await setAiVisibilitySchedule({
          data: {
            projectId,
            enabled: true,
            maxBaselineCostUsd: cost.baselineCostUsd ?? 0,
            scheduleInterval,
            // An unchanged schedule keeps its next check.
            scheduleTime:
              !tracker.enabled ||
              scheduleTimeEdited ||
              scheduleInterval !== tracker.scheduleInterval
                ? withBrowserTimeZone(scheduleTime)
                : undefined,
          },
        });
        return result.run;
      }
      return runAiVisibilityCheck({
        data: {
          projectId,
          maxCostUsd: cost.runNowCostUsd,
          promptIds,
        },
      });
    },
    onSuccess: onStarted,
  });

  return (
    <GlassDialog
      closeButton
      busy={start.isPending}
      title={
        mode === "check"
          ? "Run now"
          : tracker.enabled
            ? "Change tracking schedule"
            : "Schedule tracking"
      }
      onClose={onClose}
      actions={
        <>
          <Btn variant="quiet" disabled={start.isPending} onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            variant="primary"
            disabled={
              !cost ||
              // Approve only the current price, not the preloaded one
              // still being refreshed.
              estimate.isFetching ||
              cost.observations === 0
            }
            pending={start.isPending}
            onClick={() => start.mutate()}
          >
            {mode === "check"
              ? "Run now"
              : tracker.enabled
                ? "Save schedule"
                : "Start tracking"}
          </Btn>
        </>
      }
    >
      {estimate.isPending ? (
        <AiLoading />
      ) : estimate.isError ? (
        <AiQueryError
          error={estimate.error}
          retry={() => {
            void estimate.refetch();
          }}
        />
      ) : (
        cost && (
          <>
            {mode === "schedule" && (
              <ScheduleField
                allowManual={false}
                schedule={scheduleInterval}
                onScheduleChange={(value) => {
                  if (value !== "manual") setScheduleInterval(value);
                }}
                scheduleTime={scheduleTime}
                onScheduleTimeChange={(time) => {
                  setScheduleTime(time);
                  setScheduleTimeEdited(true);
                }}
              />
            )}
            <Field>
              <FieldLabel>
                {mode === "schedule" ? "Cost per scheduled check" : "Cost"}
              </FieldLabel>
              <span className="text-2xl font-semibold tabular-nums">
                {mode === "schedule" && "Up to "}
                {aiMoney(runCostUsd)}
              </span>
              <FieldDescription>
                {/* No per-answer price: engines cost different amounts. */}
                {cost.observations}{" "}
                {cost.observations === 1 ? "answer" : "answers"}
                {mode === "schedule"
                  ? ` · about ${aiMoney(cost.monthlyCostUsd)} a month for ${cost.checksPerMonth} ${cost.checksPerMonth === 1 ? "check" : "checks"}`
                  : isHostedClientAuthMode() &&
                    ` · ready in ${aiLiveRunDuration(cost.observations)}`}
              </FieldDescription>
              {mode === "schedule" && cost.baselineCostUsd != null && (
                <FieldDescription>
                  A one-time first check runs now for{" "}
                  <strong>{aiMoney(cost.baselineCostUsd)}</strong>
                  {isHostedClientAuthMode() &&
                    `, usually ready in ${aiFirstCheckDuration(cost.observations)}`}
                  .
                </FieldDescription>
              )}
              {/* Pausing keeps the next check, so only a tracker never scheduled has none. */}
              {mode === "check" && tracker.nextCheckAt && (
                <FieldDescription>
                  Your scheduled tracking doesn't change.
                </FieldDescription>
              )}
            </Field>
            {start.error && <AiQueryError error={start.error} />}
          </>
        )
      )}
    </GlassDialog>
  );
}
