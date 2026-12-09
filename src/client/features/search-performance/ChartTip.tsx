import { createPortal } from "react-dom";
import { cssVars } from "@/client/components/optic";
import { formatDay } from "./chartMath";
import type { Metric, MetricKey } from "./metrics";
import type { GoogleSearchUpdate } from "@/shared/google-search-updates";

export type Day = { date: string } & Record<MetricKey, number | null>;

/**
 * The chart's glass tooltip: the day, and each shown metric for it, with the
 * matching day of the previous period beside it when comparing.
 */
export function ChartTip({
  at,
  day,
  prevDay,
  metrics,
  compare,
  updates,
}: {
  at: { x: number; y: number } | null;
  day: Day | undefined;
  prevDay: Day | undefined;
  metrics: Metric[];
  compare: boolean;
  /** Google updates that landed on this day. */
  updates?: GoogleSearchUpdate[];
}) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="o-tip o-lens o-thick o-cast o-area-search-performance sp-tip"
      data-glass="tip"
      data-on={day && at ? "" : undefined}
      aria-hidden
      style={at ? { transform: `translate(${at.x}px, ${at.y}px)` } : undefined}
    >
      {day ? (
        <>
          {compare ? (
            <div className="sp-tip-row sp-tip-head">
              <span />
              <span />
              <span>{formatDay(day.date)}</span>
              <span>{prevDay ? formatDay(prevDay.date) : ""}</span>
            </div>
          ) : (
            <div className="sp-tip-date">{formatDay(day.date, true)}</div>
          )}
          {metrics.map((metric) => {
            const value = day[metric.key];
            const prevValue = prevDay?.[metric.key];
            return (
              <div
                key={metric.key}
                className="sp-tip-row"
                style={cssVars({ "--c": metric.color })}
              >
                <i className="o-dot" />
                <span className="sp-tip-k">{metric.short}</span>
                <b>{value == null ? "–" : metric.format(value)}</b>
                {compare ? (
                  <span className="sp-tip-prev">
                    {prevValue == null ? "–" : metric.format(prevValue)}
                  </span>
                ) : null}
              </div>
            );
          })}
          {updates?.map((update) => (
            <div key={update.name} className="sp-tip-date">
              Google: {update.name}
            </div>
          ))}
        </>
      ) : null}
    </div>,
    document.body,
  );
}
