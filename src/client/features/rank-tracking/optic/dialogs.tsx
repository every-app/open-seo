import { ConfirmAction, fmtInt } from "@/client/components/optic";
import {
  devicesCount,
  estimateRankCheckCredits,
  isScheduledRankTrackingInterval,
  formatRankCheckCost,
  RANK_CHECK_DURATION_COPY,
} from "@/shared/rank-tracking";
import type {
  RankTrackingConfig,
  RankTrackingRow,
} from "@/types/schemas/rank-tracking";
import type { useRankCheckTrigger } from "../useRankCheckTrigger";

/* Confirmations for the rank-tracking pages: one question, what happens, two buttons. */

export function RemoveDialog({
  open,
  count,
  pending,
  onConfirm,
  onClose,
}: {
  open: boolean;
  count: number;
  pending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  if (!open) return null;
  const noun = count === 1 ? "keyword" : "keywords";
  return (
    <ConfirmAction
      title={`Stop tracking ${count} ${noun}?`}
      confirmLabel={`Remove ${count} ${noun}`}
      pending={pending}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      They leave the table and future checks. Their ranking history is kept.
    </ConfirmAction>
  );
}

export function CheckDialog({
  check,
  config,
  rows,
}: {
  check: ReturnType<typeof useRankCheckTrigger>;
  config: RankTrackingConfig;
  rows: RankTrackingRow[];
}) {
  const { quote, estimating, keywordCount } = check;
  const dc = devicesCount(config.devices);
  const isScheduled = isScheduledRankTrackingInterval(config.scheduleInterval);
  const retry = !estimating && !quote;
  let cost = "Estimating…";
  if (quote) cost = formatRankCheckCost(quote.costUsd);
  else if (retry) {
    const fallback =
      check.costEstimate ??
      estimateRankCheckCredits(
        rows.map((row) => row.keyword),
        config.devices,
        config.serpDepth,
      );
    cost = `~${formatRankCheckCost(fallback.costUsd)}`;
  }
  const noun = keywordCount === 1 ? "keyword" : "keywords";
  return (
    <ConfirmAction
      className="o-area-rank-tracking"
      title={`Check ${keywordCount} ${noun} now?`}
      confirmLabel={retry ? "Retry estimate" : "Start check"}
      confirmDisabled={estimating || check.isBusy || (!retry && !keywordCount)}
      tone="default"
      pending={check.isPending}
      onConfirm={retry ? check.retryEstimate : check.startCheck}
      onClose={check.closeDialog}
      extra={
        <dl className="rt-cost">
          <div>
            <dt>Checks</dt>
            <dd>
              {keywordCount} {noun} × {dc} {dc === 1 ? "device" : "devices"}
            </dd>
          </div>
          <div>
            <dt>{quote ? "Costs up to" : "Estimated cost"}</dt>
            <dd aria-live="polite">{cost}</dd>
          </div>
        </dl>
      }
    >
      {RANK_CHECK_DURATION_COPY}
      {isScheduled ? " Your scheduled checks don't change." : null}
    </ConfirmAction>
  );
}

export function RefreshStatsDialog({
  open,
  keywordCount,
  onConfirm,
  onClose,
}: {
  open: boolean;
  keywordCount: number;
  onConfirm: () => void;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <ConfirmAction
      title="Update keyword stats?"
      confirmLabel="Update stats"
      tone="default"
      onConfirm={onConfirm}
      onClose={onClose}
    >
      This fetches new volume, difficulty and CPC for all {fmtInt(keywordCount)}{" "}
      tracked {keywordCount === 1 ? "keyword" : "keywords"}. Each keyword uses
      credits. Positions don't change.
    </ConfirmAction>
  );
}

export function ArchiveDialog({
  target,
  pending,
  onConfirm,
  onClose,
}: {
  target: { id: string; domain: string } | null;
  pending: boolean;
  onConfirm: (id: string) => void;
  onClose: () => void;
}) {
  if (!target) return null;
  return (
    <ConfirmAction
      title={`Archive ${target.domain}?`}
      confirmLabel="Archive domain"
      pending={pending}
      onConfirm={() => onConfirm(target.id)}
      onClose={onClose}
    >
      Scheduled checks stop and the domain leaves this list. Its ranking history
      is kept.
    </ConfirmAction>
  );
}
