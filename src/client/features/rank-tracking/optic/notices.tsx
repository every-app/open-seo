import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  WarningIcon,
  ClockIcon,
  CreditCardIcon,
  LockIcon,
} from "@phosphor-icons/react";
import { useHostedPlanGate } from "@/client/features/billing/HostedPlanGate";
import { GetCreditsButton } from "@/client/features/billing/InsufficientCreditsError";
import { getScheduledRankChecksPaused } from "@/serverFunctions/rank-tracking";
import { SUBSCRIBE_ROUTE } from "@/shared/billing";
import {
  isOutOfCreditsRunError,
  isUnsupportedLocationRunError,
  QUEUED_CHECK_COPY,
  RANK_CHECK_DELAYED_ERROR,
  RANK_CHECK_PROVIDER_ERROR,
} from "@/shared/rank-tracking";
import type { useRankRunPolling } from "../useRankRunPolling";
import { Notice } from "@/client/components/optic";
import { ExternalTextLink, WHAT_CHANGED_URL } from "./cells";

/**
 * Why scheduled checks haven't started: paused by ops during a provider
 * outage, or queued because the scheduler is running behind. Free plans never
 * run scheduled checks, so they get the upgrade notice instead.
 */
export function ScheduledChecksNotice({
  hasScheduledCheck,
  queued,
}: {
  hasScheduledCheck: boolean;
  /** Scheduled checks past their time that haven't started. */
  queued: number;
}) {
  const affected = useHostedPlanGate() === "paid" && hasScheduledCheck;
  const { data: paused } = useQuery({
    queryKey: ["scheduledRankChecksPaused"],
    queryFn: () => getScheduledRankChecksPaused(),
    enabled: affected,
  });
  if (!affected) return null;
  if (paused) {
    return (
      <Notice
        tone="warn"
        icon={WarningIcon}
        title="Scheduled checks are paused"
      >
        while our rankings data provider recovers from an outage. They catch up
        on their own once it's back.
      </Notice>
    );
  }
  if (queued === 0) return null;
  return queued === 1 ? (
    <Notice icon={ClockIcon} title="A scheduled check is queued.">
      {QUEUED_CHECK_COPY}
    </Notice>
  ) : (
    <Notice icon={ClockIcon} title={`${queued} scheduled checks are queued.`}>
      They will start on their own when we have capacity.
    </Notice>
  );
}

export function FreePlanNotice() {
  return (
    <Notice
      tone="warn"
      icon={LockIcon}
      title="Positions aren't checked on the free plan."
      action={
        <Link
          className="o-btn o-btn-secondary o-sm"
          to={SUBSCRIBE_ROUTE}
          search={{ upgrade: true }}
        >
          Upgrade plan
        </Link>
      }
    />
  );
}

/** What the latest check needs you to know: running, delayed, stale, failed or incomplete. */
export function RunNotice({
  run,
}: {
  run: ReturnType<typeof useRankRunPolling>;
}) {
  if (!run) return null;

  if (run.maybeStale) {
    return (
      <Notice
        tone="warn"
        icon={WarningIcon}
        title="This check stopped responding."
      >
        You can start a new one to replace it.
      </Notice>
    );
  }
  if (run.isDelayed) {
    return (
      <Notice tone="warn" icon={ClockIcon} title="This check is delayed">
        because our search data provider is slow. We keep waiting for up to 6
        hours, and you can leave this page.
      </Notice>
    );
  }
  if (run.status === "pending" || run.status === "running") {
    return (
      <Notice icon={ClockIcon} title="This check takes about an hour">
        because Google's results have been unreliable lately. You can leave this
        page while it runs.{" "}
        <ExternalTextLink href={WHAT_CHANGED_URL}>
          Read what changed
        </ExternalTextLink>
      </Notice>
    );
  }
  if (run.status === "failed" && isOutOfCreditsRunError(run.errorMessage)) {
    return (
      <Notice
        tone="bad"
        icon={CreditCardIcon}
        title="Your last rank check didn't run."
        action={<GetCreditsButton />}
      >
        There weren't enough credits for it.
      </Notice>
    );
  }
  if (
    run.status === "failed" &&
    isUnsupportedLocationRunError(run.errorMessage)
  ) {
    return (
      <Notice
        tone="bad"
        icon={WarningIcon}
        title="Your last rank check didn't run."
      >
        {run.errorMessage}
      </Notice>
    );
  }
  if (
    run.status === "failed" &&
    run.errorMessage === RANK_CHECK_DELAYED_ERROR
  ) {
    return (
      <Notice
        tone="warn"
        icon={WarningIcon}
        title="We couldn't finish your last check."
      >
        Our search data provider didn't return Google's results within 6 hours.
        Please try again later.
      </Notice>
    );
  }
  if (run.errorMessage?.startsWith(RANK_CHECK_PROVIDER_ERROR)) {
    return run.status === "failed" ? (
      <Notice
        tone="warn"
        icon={WarningIcon}
        title="We couldn't update your rankings."
      >
        Our search data provider couldn't return results. Please try again
        later.
      </Notice>
    ) : (
      <Notice
        tone="warn"
        icon={WarningIcon}
        title="Some rankings couldn't be updated."
      >
        Our search data provider didn't return all results. We show the last
        known positions where available.
      </Notice>
    );
  }
  if (run.status === "failed") {
    return (
      <Notice
        tone="warn"
        icon={WarningIcon}
        title="We couldn't finish your last check."
      >
        Google's results have been unreliable for all rank trackers lately.
        Please try again later.{" "}
        <ExternalTextLink href={WHAT_CHANGED_URL}>
          Read what changed
        </ExternalTextLink>
      </Notice>
    );
  }
  // A completed run only has an error message when some checks have no result.
  if (run.status === "completed" && run.errorMessage) {
    return (
      <Notice
        tone="warn"
        icon={WarningIcon}
        title="Some keywords couldn't be checked."
      >
        Google's results have been unreliable for all rank trackers lately, so
        these show their last known position.{" "}
        <ExternalTextLink href={WHAT_CHANGED_URL}>
          Read what changed
        </ExternalTextLink>
      </Notice>
    );
  }
  return null;
}
