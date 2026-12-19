import type { ComponentType, ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CreditCardIcon, LockIcon, WarningIcon } from "@phosphor-icons/react";
import { useHostedPlanGate } from "@/client/features/billing/HostedPlanGate";
import { GetCreditsButton } from "@/client/features/billing/InsufficientCreditsError";
import { getScheduledLocalChecksPaused } from "@/serverFunctions/local-seo";
import { SUBSCRIBE_ROUTE } from "@/shared/billing";
import { plural } from "./LocalParts";

function LocalNotice({
  tone = "warn",
  icon: Icon,
  title,
  children,
  action,
}: {
  tone?: "warn" | "bad";
  icon: ComponentType<{ "aria-hidden"?: boolean }>;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      className="o-ls-notice o-panel o-thick o-cast"
      data-tone={tone}
      role={tone === "bad" ? "alert" : "status"}
    >
      <span className="o-ls-notice-ic">
        <Icon aria-hidden />
      </span>
      <p>
        <b>{title}</b>
        {children ? <> {children}</> : null}
      </p>
      {action ? <div className="o-ls-notice-act">{action}</div> : null}
    </div>
  );
}

/** Shown while ops has paused scheduled local checks during a provider outage. */
export function ScheduledLocalChecksPausedNotice({
  hasScheduledCheck,
}: {
  hasScheduledCheck: boolean;
}) {
  const affected = useHostedPlanGate() === "paid" && hasScheduledCheck;
  const { data: paused } = useQuery({
    queryKey: ["scheduledLocalChecksPaused"],
    queryFn: () => getScheduledLocalChecksPaused(),
    enabled: affected,
  });
  if (!affected || !paused) return null;
  return (
    <LocalNotice
      tone="warn"
      icon={WarningIcon}
      title="Scheduled checks are paused"
    >
      while our maps data provider recovers from an outage. They catch up on
      their own once it's back.
    </LocalNotice>
  );
}

export function LocalTrackerSkipNotice({
  reason,
  onManageKeywords,
}: {
  reason: string | null;
  onManageKeywords: (() => void) | null;
}) {
  if (reason === "insufficient_credits") {
    return (
      <LocalNotice
        tone="bad"
        icon={CreditCardIcon}
        title="The last scheduled check was skipped."
        action={<GetCreditsButton />}
      >
        There weren't enough credits for it.
      </LocalNotice>
    );
  }
  if (reason === "plan_required") {
    return (
      <LocalNotice
        tone="warn"
        icon={LockIcon}
        title="The last scheduled check was skipped."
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
      </LocalNotice>
    );
  }
  if (reason === "no_keywords") {
    return (
      <LocalNotice
        tone="warn"
        icon={WarningIcon}
        title="The last scheduled check was skipped."
        action={
          onManageKeywords ? (
            <button
              type="button"
              className="o-btn o-btn-secondary o-sm"
              onClick={onManageKeywords}
            >
              Add keywords
            </button>
          ) : null
        }
      >
        Add keywords to start checking rankings.
      </LocalNotice>
    );
  }
  return null;
}

export function LocalListSkipNotices({
  creditSkips,
  planSkips,
}: {
  creditSkips: number;
  planSkips: number;
}) {
  return (
    <>
      {creditSkips > 0 ? (
        <LocalNotice
          tone="bad"
          icon={CreditCardIcon}
          title={`${plural(creditSkips, "scheduled check")} ${creditSkips === 1 ? "was" : "were"} skipped.`}
          action={<GetCreditsButton />}
        >
          There weren't enough credits for {creditSkips === 1 ? "it" : "them"}.
        </LocalNotice>
      ) : null}
      {planSkips > 0 ? (
        <LocalNotice
          tone="warn"
          icon={LockIcon}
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
        </LocalNotice>
      ) : null}
    </>
  );
}
