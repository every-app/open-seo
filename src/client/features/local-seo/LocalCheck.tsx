import { useState } from "react";
import { v4 as uuidv4 } from "uuid";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { WarningIcon, PlayIcon } from "@phosphor-icons/react";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import { GetCreditsButton } from "@/client/features/billing/InsufficientCreditsError";
import { GlassDialog, JobMeter, Spinner } from "@/client/components/optic";
import {
  startLocalCheck,
  type getLocalTracker,
} from "@/serverFunctions/local-seo";
import { LocalCheckTrigger } from "@/shared/local-seo";
import { formatLocalCost, plural } from "./LocalParts";

type TrackerData = Awaited<ReturnType<typeof getLocalTracker>>;

// The workflow runs a keyword's points in waves of six live searches, each
// wave ~3-5 s, so a check takes about five seconds per wave.
function checkDurationLabel(keywords: number, points: number) {
  const seconds = keywords * Math.ceil(points / 6) * 5;
  return seconds < 60
    ? "under a minute"
    : `about ${Math.ceil(seconds / 60)} minute${seconds > 60 ? "s" : ""}`;
}

/** A check in progress, where "Check rankings" was. */
export function CheckMeter({
  data,
  checkId,
}: {
  data: TrackerData;
  checkId: string;
}) {
  const { checks, estimate, scans } = data;
  const scheduled =
    checks.find((check) => check.id === checkId)?.trigger ===
    LocalCheckTrigger.Scheduled;
  const done = scans
    .filter((scan) => scan.checkId === checkId)
    .reduce((total, scan) => total + (scan.summary?.completed ?? 0), 0);
  const duration = scheduled
    ? "a few minutes"
    : checkDurationLabel(estimate.keywords, estimate.points);
  return (
    <JobMeter
      label="Checking"
      done={done}
      total={estimate.searches}
      unit="searches"
      title={`Checking ${plural(estimate.keywords, "keyword")} from ${plural(estimate.points, "point")}. Usually takes ${duration}.`}
    />
  );
}

/** Asks before a check: what runs, how long it takes, what it costs. */
export function CheckDialog({
  projectId,
  data,
  onClose,
  onStarted,
}: {
  projectId: string;
  data: TrackerData;
  onClose: () => void;
  onStarted: () => void;
}) {
  const { tracker, estimate } = data;
  const queryClient = useQueryClient();
  // One id per dialog, so a double click can't start two checks.
  const [requestId] = useState(() => uuidv4());
  const start = useMutation({
    mutationFn: () =>
      startLocalCheck({
        data: {
          projectId,
          trackerId: tracker.id,
          requestId,
          maxCostCredits: estimate.costCredits,
        },
      }),
    // The error shows inside the dialog.
    meta: { errorToast: false },
    onSuccess: async () => {
      onStarted();
      await queryClient.invalidateQueries({
        queryKey: ["localSeo", projectId],
      });
    },
  });
  const outOfCredits = getErrorCode(start.error) === "INSUFFICIENT_CREDITS";
  const cost = formatLocalCost(estimate.costUsd);
  return (
    <GlassDialog
      className="o-area-local-seo"
      title={`Check ${plural(estimate.keywords, "keyword")}?`}
      description={
        tracker.scheduleInterval !== "manual"
          ? `We search Google Maps on mobile from every point of ${tracker.title}'s area. Your scheduled checks don't change.`
          : `We search Google Maps on mobile from every point of ${tracker.title}'s area.`
      }
      onClose={onClose}
      busy={start.isPending}
      actions={
        <>
          <button
            type="button"
            className="o-btn o-btn-quiet"
            disabled={start.isPending}
            onClick={onClose}
          >
            Cancel
          </button>
          {outOfCredits ? (
            <GetCreditsButton />
          ) : (
            <button
              type="button"
              className="o-btn o-btn-primary"
              disabled={start.isPending}
              onClick={() => start.mutate()}
            >
              {start.isPending ? (
                <Spinner size="xs" />
              ) : (
                <PlayIcon aria-hidden />
              )}
              Run check
            </button>
          )}
        </>
      }
    >
      <dl className="o-ls-sum">
        <div>
          <dt>Searches</dt>
          <dd className="o-tnum">
            {estimate.keywords} keywords × {estimate.points} points ={" "}
            <b>{estimate.searches.toLocaleString()}</b>
          </dd>
        </div>
        <div>
          <dt>Takes</dt>
          <dd>{checkDurationLabel(estimate.keywords, estimate.points)}</dd>
        </div>
        <div>
          <dt>Costs up to</dt>
          <dd>
            <b className="o-tnum">{cost}</b>
          </dd>
        </div>
      </dl>
      {start.isError ? (
        <p className="o-error-strip o-ls-strip" role="alert">
          <WarningIcon aria-hidden />
          <span>
            {getStandardErrorMessage(
              start.error,
              "The check couldn't start. Please try again.",
            )}
          </span>
        </p>
      ) : null}
    </GlassDialog>
  );
}
