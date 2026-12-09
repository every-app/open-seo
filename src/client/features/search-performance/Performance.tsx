import { useState } from "react";
import { cn } from "cn";
import { cssVars, Switch } from "@/client/components/optic";
import {
  Delta,
  hasValue,
  metricChange,
  METRICS,
  type MetricKey,
  type Totals,
} from "./metrics";
import { formatPeriod } from "./chartMath";
import { PerformanceChart } from "./PerformanceChart";
import type { Report } from "./SearchPerformanceColumns";

type Trend = Report["trend"];

/**
 * The four headline numbers against the previous period. Each is also the
 * chart's toggle for its line: the lit ones are glass lozenges, keyed in
 * their line's colour.
 */
function MetricTiles({
  totals,
  prevTotals,
  showPosition,
  active,
  onToggle,
  compact,
}: {
  totals: Totals;
  prevTotals: Totals;
  showPosition: boolean;
  active: MetricKey[];
  onToggle: (key: MetricKey) => void;
  compact: boolean;
}) {
  const metrics = METRICS.filter(
    (metric) => showPosition || metric.key !== "position",
  );
  return (
    <div
      className={cn("sp-tiles", compact && "sp-compact")}
      role="group"
      aria-label="Metrics shown in the chart"
      style={cssVars({ "--n": String(metrics.length) })}
    >
      {metrics.map((metric) => {
        const on = active.includes(metric.key);
        const value = totals[metric.key];
        const change = metricChange(metric.key, totals, prevTotals);
        return (
          <button
            key={metric.key}
            type="button"
            className={cn("sp-tile", on && "o-thick o-cast")}
            aria-pressed={on}
            data-on={on ? "" : undefined}
            style={cssVars({ "--c": metric.color })}
            onClick={() => onToggle(metric.key)}
            title={
              on && active.length === 1
                ? undefined
                : on
                  ? `Hide ${metric.noun} from the chart`
                  : `Show ${metric.noun} in the chart`
            }
          >
            <span className="sp-tile-k">
              <i className="sp-key-box" aria-hidden />
              {metric.label}
            </span>
            <span className="sp-tile-v">
              {hasValue(metric.key, totals) ? metric.format(value) : "–"}
            </span>
            <span className="sp-tile-d">
              <Delta change={change} />
              {change ? (
                <span className="sp-tile-was" aria-hidden>
                  vs {metric.format(prevTotals[metric.key])}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function chartTitle(active: MetricKey[]) {
  const nouns = METRICS.filter((metric) => active.includes(metric.key)).map(
    (metric) => metric.noun,
  );
  const list =
    nouns.length <= 1
      ? nouns[0]
      : `${nouns.slice(0, -1).join(", ")} and ${nouns.at(-1)}`;
  return `Daily ${list}`;
}

/**
 * Totals and the daily chart for one scope: the whole report on the page, or
 * one query or page in the drawer.
 */
export function Performance({
  totals,
  prevTotals,
  trend,
  prevTrend,
  showPosition,
  initialMetrics = ["clicks"],
  compact = false,
}: {
  totals: Totals;
  prevTotals: Totals;
  trend: Trend;
  prevTrend: Trend;
  /** Discover and Google News report no position. */
  showPosition: boolean;
  initialMetrics?: MetricKey[];
  /** The drawer's narrower version. */
  compact?: boolean;
}) {
  const [picked, setPicked] = useState<MetricKey[]>(initialMetrics);
  const [compare, setCompare] = useState(true);
  // A search type without position drops that line.
  const active = picked.filter((key) => showPosition || key !== "position");
  const metrics = active.length > 0 ? active : (["clicks"] as MetricKey[]);
  const toggle = (key: MetricKey) =>
    setPicked((current) => {
      if (!current.includes(key)) return [...current, key];
      // Keep one line on, or the chart would be empty.
      return metrics.length > 1
        ? current.filter((item) => item !== key)
        : current;
    });

  const first = trend[0]?.date;
  const last = trend.at(-1)?.date;
  const prevFirst = prevTrend[0]?.date;
  const prevLast = prevTrend.at(-1)?.date;
  const noData = totals.impressions === 0 && prevTotals.impressions === 0;

  return (
    <>
      <MetricTiles
        totals={totals}
        prevTotals={prevTotals}
        showPosition={showPosition}
        active={metrics}
        onToggle={toggle}
        compact={compact}
      />
      <div className="sp-chart-wrap">
        <div className="sp-chart-head">
          <h3 className="o-sub-title">{chartTitle(metrics)}</h3>
          {compare && !noData && first && last && prevFirst && prevLast ? (
            <span className="sp-legend" aria-hidden>
              <span>
                <i className="sp-swatch" />
                {formatPeriod(first, last)}
              </span>
              <span>
                <i className="sp-swatch sp-dashed" />
                {formatPeriod(prevFirst, prevLast)}
              </span>
            </span>
          ) : null}
          <span className="o-grow" />
          {noData ? null : (
            <label className="sp-compare">
              <span>Previous period</span>
              <Switch checked={compare} onCheckedChange={setCompare} />
            </label>
          )}
        </div>
        {noData ? (
          <div
            className="sp-chart-empty"
            style={{ height: compact ? 180 : 220 }}
          >
            <b>No search data for these dates</b>
            <span>New sites and pages can take a few days to appear.</span>
          </div>
        ) : (
          <PerformanceChart
            trend={trend}
            prevTrend={prevTrend}
            metrics={metrics}
            compare={compare}
            label={chartTitle(metrics)}
            height={compact ? 180 : 220}
          />
        )}
      </div>
    </>
  );
}
