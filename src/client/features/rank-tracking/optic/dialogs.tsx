import { ConfirmAction, fmtInt } from "@/client/components/optic";
import { devicesCount, RANK_CHECK_DURATION_COPY } from "@/shared/rank-tracking";
import type { RankTrackingConfig } from "@/types/schemas/rank-tracking";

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
  open,
  keywordCount,
  devices,
  costUsd,
  isScheduled,
  pending,
  onConfirm,
  onClose,
}: {
  open: boolean;
  keywordCount: number;
  devices: RankTrackingConfig["devices"];
  /** Server estimate; it prices each keyword's text (operators cost 5x). */
  costUsd: number | undefined;
  isScheduled: boolean;
  pending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  if (!open) return null;
  const dc = devicesCount(devices);
  const noun = keywordCount === 1 ? "keyword" : "keywords";
  return (
    <ConfirmAction
      className="o-area-rank-tracking"
      title={`Check ${keywordCount} ${noun} now?`}
      confirmLabel="Start check"
      tone="default"
      pending={pending}
      onConfirm={onConfirm}
      onClose={onClose}
      extra={
        <dl className="rt-cost">
          <div>
            <dt>Checks</dt>
            <dd>
              {keywordCount} {noun} × {dc} {dc === 1 ? "device" : "devices"}
            </dd>
          </div>
          {costUsd != null ? (
            <div>
              <dt>Costs up to</dt>
              <dd>${costUsd.toFixed(2)}</dd>
            </div>
          ) : null}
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
