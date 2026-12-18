import { useMemo } from "react";
import { ArrowRightIcon } from "@phosphor-icons/react";
import type { RankTrackingRow } from "@/types/schemas/rank-tracking";
import { MoveBadge } from "./cells";
import { biggestMoves, type Device, type Mover } from "./positions";

const MOVER_LIMIT = 5;

export function MoversColumn({
  rows,
  device,
  depth,
  since,
  hasChecks,
  compared,
  onOpenKeyword,
}: {
  rows: RankTrackingRow[];
  device: Device;
  depth: number;
  since: string;
  hasChecks: boolean;
  compared: boolean;
  onOpenKeyword?: (row: RankTrackingRow) => void;
}) {
  const { gains, drops } = useMemo(
    () => biggestMoves(rows, device, depth, MOVER_LIMIT),
    [rows, device, depth],
  );
  const none = gains.length === 0 && drops.length === 0;

  return (
    <div className="o-serp rt-movers">
      <div className="o-sub-head">
        <h3 className="o-sub-title">
          Biggest moves
          <span className="o-hint">since {since}</span>
        </h3>
      </div>
      <div className="o-serp-body">
        {!hasChecks ? (
          <p className="rt-movers-empty">
            Moves show here once the keywords have been checked twice.
          </p>
        ) : !compared ? (
          <p className="rt-movers-empty">
            Nothing to compare yet. Moves show after the next check.
          </p>
        ) : none ? (
          <p className="rt-movers-empty">
            No measured position changes since {since}.
          </p>
        ) : (
          <>
            {gains.length > 0 ? (
              <MoverGroup
                title="Up"
                movers={gains}
                device={device}
                onOpenKeyword={onOpenKeyword}
              />
            ) : null}
            {drops.length > 0 ? (
              <MoverGroup
                title="Down"
                movers={drops}
                device={device}
                onOpenKeyword={onOpenKeyword}
              />
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function MoverGroup({
  title,
  movers,
  device,
  onOpenKeyword,
}: {
  title: string;
  movers: Mover[];
  device: Device;
  onOpenKeyword?: (row: RankTrackingRow) => void;
}) {
  return (
    <div className="rt-mover-group">
      <h4>{title}</h4>
      <ul>
        {movers.map(({ row, move }) => {
          const result = row[device];
          return (
            <li key={row.trackingKeywordId}>
              <button
                type="button"
                className="rt-mover"
                disabled={!onOpenKeyword}
                onClick={() => onOpenKeyword?.(row)}
                title={
                  onOpenKeyword
                    ? `${row.keyword}: position history`
                    : row.keyword
                }
              >
                <span className="rt-mover-move">
                  <MoveBadge move={move} />
                </span>
                <span className="rt-mover-kw">{row.keyword}</span>
                <span className="rt-mover-path">
                  <span>{result.previousPosition ?? "–"}</span>
                  <ArrowRightIcon aria-hidden />
                  <b>{result.position}</b>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
