import { plural } from "./positions";
import {
  WarningIcon,
  PlusIcon,
  ArrowClockwiseIcon,
  TrendUpIcon,
} from "@phosphor-icons/react";
import { Panel, Spinner } from "@/client/components/optic";
import { GetCreditsButton } from "@/client/features/billing/InsufficientCreditsError";
import { useCreditBalance } from "@/client/features/billing/useCreditBalance";
import { Notice } from "./cells";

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

const SKELETON_WIDTHS = [46, 38, 54];

export function ListSkeleton() {
  return (
    <div className="o-tbl o-skeleton rt-list-skeleton" aria-busy>
      {SKELETON_WIDTHS.map((width, index) => (
        <div key={index} className="o-row">
          <span className="o-cell rt-domain">
            <span className="o-ghost" style={{ width: 16, height: 16 }} />
            <span className="o-ghost" style={{ width: `${width}%` }} />
          </span>
          <span className="o-cell">
            <span className="o-ghost" style={{ width: 96 }} />
          </span>
          <span className="o-cell">
            <span
              className="o-ghost"
              style={{ width: 28, marginLeft: "auto" }}
            />
          </span>
          <span className="o-cell">
            <span className="o-ghost" style={{ width: 72 }} />
          </span>
        </div>
      ))}
    </div>
  );
}

/** First visit: the action, then what rank tracking does in three steps. */
export function StartPanel({ onAddDomain }: { onAddDomain: () => void }) {
  return (
    <Panel className="rt-start" labelledBy="rt-start-title">
      <div className="o-msg">
        <span className="o-ic">
          <TrendUpIcon aria-hidden />
        </span>
        <h3 id="rt-start-title">Track where you rank on Google</h3>
        <div className="o-actions">
          <button
            type="button"
            className="o-btn o-btn-primary"
            onClick={onAddDomain}
          >
            <PlusIcon aria-hidden />
            Add domain
          </button>
        </div>
      </div>
      <ol className="rt-steps">
        <li>
          <span className="rt-step-n">1</span>
          <b>Add a domain</b>
          <span>Pick the country, city and devices to check.</span>
        </li>
        <li>
          <span className="rt-step-n">2</span>
          <b>Choose keywords</b>
          <span>We suggest the ones the site already ranks for.</span>
        </li>
        <li>
          <span className="rt-step-n">3</span>
          <b>See what moved</b>
          <span>Each check shows gains, drops and the full history.</span>
        </li>
      </ol>
    </Panel>
  );
}
