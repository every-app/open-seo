import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { MonthlySearch } from "@/types/keywords";
import {
  lastTwelveMonths,
  MONTH_SHORT_LABELS,
} from "@/client/features/keywords/utils";
import { fmtCompact, fmtInt } from "@/client/components/optic";

type Point = { label: string; month: string; value: number };

function toPoints(trend: MonthlySearch[]): Point[] {
  return lastTwelveMonths(trend).map((entry) => ({
    label: MONTH_SHORT_LABELS[entry.month - 1] ?? `M${entry.month}`,
    month: `${MONTH_SHORT_LABELS[entry.month - 1] ?? ""} ${entry.year}`,
    value: entry.searchVolume,
  }));
}

/** "Nov 2025 – Oct 2026" */
export function trendRange(trend: MonthlySearch[]) {
  const points = toPoints(trend);
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return null;
  return first.month === last.month
    ? first.month
    : `${first.month} – ${last.month}`;
}

/**
 * Monthly searches as bars, with the value over each one. Hover or arrow keys
 * show the exact month in a glass tooltip.
 */
export function TrendChart({
  trend,
  label,
}: {
  trend: MonthlySearch[];
  label: string;
}) {
  const points = useMemo(() => toPoints(trend), [trend]);
  const [active, setActive] = useState(-1);
  const [tipAt, setTipAt] = useState<{ x: number; y: number } | null>(null);
  const plotRef = useRef<HTMLDivElement>(null);

  const max = Math.max(1, ...points.map((p) => p.value));
  const barHeight = (value: number) => (Math.max(0, value) / max) * 100;
  // Leave room above the tallest bar for its value.
  const usable = 82;

  const place = (index: number) => {
    setActive(index);
    const col = plotRef.current?.children.item(index);
    const bar = col?.querySelector<HTMLElement>(".o-bar");
    if (!(col instanceof HTMLElement) || !bar) return setTipAt(null);
    const r = bar.getBoundingClientRect();
    const c = col.getBoundingClientRect();
    const plot = plotRef.current?.getBoundingClientRect();
    // Beside the bar, never over it or over the chart's title: to the right,
    // or to the left near the right edge, level with the top of the bar.
    // Above the bar's value label when there is room in the plot; beside the
    // top of the bar when the bar is tall. Never over the bar or the title.
    const width = 156;
    const height = 72;
    const top = plot?.top ?? 0;
    const above = r.top - 24 - height;
    if (above >= top) {
      const x = c.left + c.width / 2 - width / 2;
      // Kept inside the panel's edges.
      const left = (plot?.left ?? 20) - 12;
      const right = (plot?.right ?? window.innerWidth - 20) + 12;
      setTipAt({
        x: Math.max(left, Math.min(x, right - width)),
        y: above,
      });
      return;
    }
    let x = c.right + 4;
    if (x + width > (plot?.right ?? window.innerWidth) + 24)
      x = c.left - width - 4;
    setTipAt({ x, y: Math.max(top, r.top - 12) });
  };
  const clear = () => {
    setActive(-1);
    setTipAt(null);
  };

  if (points.length === 0) {
    return (
      <div className="o-chart-empty">
        No monthly search data for this keyword.
      </div>
    );
  }

  const peak = points.reduce((a, b) => (b.value > a.value ? b : a));
  const point = active >= 0 ? points[active] : undefined;
  const previous = active > 0 ? points[active - 1] : undefined;
  const previousLabel = previous?.label ?? "";
  const change =
    point && previous && previous.value > 0
      ? Math.round(((point.value - previous.value) / previous.value) * 100)
      : null;

  return (
    <div
      className="o-chart"
      tabIndex={0}
      role="img"
      aria-label={`${label}, ${points[0]?.month} to ${points.at(-1)?.month}. Peak ${fmtInt(peak.value)} in ${peak.month}.`}
      onKeyDown={(event) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const next =
          active < 0 ? (step > 0 ? 0 : points.length - 1) : active + step;
        place(Math.max(0, Math.min(points.length - 1, next)));
      }}
      onBlur={clear}
      onMouseLeave={clear}
    >
      <div ref={plotRef} className="o-plot">
        {points.map((p, index) => (
          <div
            key={p.month}
            className={index === active ? "o-col o-on" : "o-col"}
            onMouseEnter={() => place(index)}
          >
            <span className="o-val">{fmtCompact(p.value)}</span>
            <span
              className="o-bar"
              style={{ height: `${(barHeight(p.value) * usable) / 100}%` }}
            />
          </div>
        ))}
      </div>
      <div className="o-xaxis" aria-hidden>
        {points.map((p, index) => (
          <span key={p.month} className={index === active ? "o-on" : undefined}>
            {p.label}
          </span>
        ))}
      </div>
      {typeof document !== "undefined"
        ? createPortal(
            <div
              className="o-tip o-lens o-thick o-cast"
              data-glass="tip"
              data-on={point && tipAt ? "" : undefined}
              aria-hidden
              style={
                tipAt
                  ? { transform: `translate(${tipAt.x}px, ${tipAt.y}px)` }
                  : undefined
              }
            >
              {point ? (
                <>
                  <span className="o-t-m">{point.month}</span>
                  <span className="o-t-v">
                    {fmtInt(point.value)}
                    <small>searches</small>
                  </span>
                  <span className="o-t-d">
                    {change == null
                      ? "First month shown"
                      : change === 0
                        ? `Same as ${previousLabel}`
                        : `${change > 0 ? "+" : "−"}${fmtInt(Math.abs(change))}% vs ${previousLabel}`}
                  </span>
                </>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
