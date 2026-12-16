import { plural } from "./positions";
import {
  WarningIcon,
  PlusIcon,
  ArrowClockwiseIcon,
  TrendUpIcon,
} from "@phosphor-icons/react";
import {
  Panel,
  SectionMessage,
  Spinner,
  StartSteps,
} from "@/client/components/optic";
import { GetCreditsButton } from "@/client/features/billing/InsufficientCreditsError";
import { useCreditBalance } from "@/client/features/billing/useCreditBalance";
import { Notice } from "@/client/components/optic";

export function RetryButton({
  busy,
  onClick,
}: {
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="o-btn o-btn-secondary o-sm"
      disabled={busy}
      onClick={onClick}
    >
      {busy ? <Spinner size="xs" /> : <ArrowClockwiseIcon aria-hidden />}
      Try again
    </button>
  );
}

/** A spent auto-reload budget holds credits back, so it isn't "out of credits". */
export function CreditsSkipNotice({ count }: { count: number }) {
  const { autoReloadState } = useCreditBalance();
  const reason =
    autoReloadState === "budget_spent"
      ? "your monthly auto-reload budget is spent"
      : "you're out of credits";
  return (
    <Notice
      tone="warn"
      icon={WarningIcon}
      title={`${plural(count, "scheduled check")} ${count === 1 ? "was" : "were"} skipped`}
      action={<GetCreditsButton />}
    >
      because {reason}.
    </Notice>
  );
}

/** First visit: the action, then what rank tracking does in three steps. */
export function StartPanel({ onAddDomain }: { onAddDomain: () => void }) {
  return (
    <Panel labelledBy="rt-start-title">
      <SectionMessage
        size="page"
        icon={TrendUpIcon}
        title="Track where you rank on Google"
        titleId="rt-start-title"
        actions={
          <button
            type="button"
            className="o-btn o-btn-primary"
            onClick={onAddDomain}
          >
            <PlusIcon aria-hidden />
            Add domain
          </button>
        }
      />
      <StartSteps
        steps={[
          {
            title: "Add a domain",
            body: "Pick the country, city and devices to check.",
          },
          {
            title: "Choose keywords",
            body: "We suggest the ones the site already ranks for.",
          },
          {
            title: "See what moved",
            body: "Each check shows gains, drops and the full history.",
          },
        ]}
      />
    </Panel>
  );
}
