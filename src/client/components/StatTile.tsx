import type { ReactNode } from "react";
import { ArrowDownIcon, ArrowUpIcon } from "@phosphor-icons/react";

/** A row of headline numbers, at the top of a panel. */
export function StatTiles({ children }: { children: ReactNode }) {
  return <dl className="fk-stats">{children}</dl>;
}

/**
 * One headline number inside `StatTiles`: a quiet label over a big tabular
 * number.
 *
 * `delta` compares the value with the previous period and shows the percent
 * change. It shows nothing when either side is missing or the previous value
 * is zero.
 */
export function StatTile({
  label,
  value,
  tone,
  delta,
  hint,
}: {
  label: string;
  value: string;
  /** Colors the value, for counts that are good or bad news on their own. */
  tone?: "success" | "destructive";
  delta?: { current: number | null; previous: number | null };
  hint?: string;
}) {
  const percent = delta ? percentChange(delta.current, delta.previous) : null;
  return (
    <div className="fk-stat">
      <dt>{label}</dt>
      <dd
        className="o-v"
        data-tone={
          tone === "success"
            ? "good"
            : tone === "destructive"
              ? "bad"
              : undefined
        }
      >
        {value}
      </dd>
      {percent === null ? null : (
        <dd>
          <span
            className="fk-delta"
            data-tone={percent > 0 ? "good" : percent < 0 ? "bad" : undefined}
          >
            {percent > 0 ? (
              <ArrowUpIcon aria-hidden />
            ) : percent < 0 ? (
              <ArrowDownIcon aria-hidden />
            ) : null}
            <span className="o-sr">
              {percent > 0 ? "Up " : percent < 0 ? "Down " : ""}
            </span>
            {Math.abs(percent)}%
          </span>
        </dd>
      )}
      {hint ? <dd className="fk-stat-hint">{hint}</dd> : null}
    </div>
  );
}

function percentChange(
  current: number | null,
  previous: number | null,
): number | null {
  if (current === null || previous === null || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}
