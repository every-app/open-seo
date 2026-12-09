import { useId, useLayoutEffect, useRef, useState } from "react";
import { cssVars } from "@/client/components/optic";
import { googleUpdatesByPoint } from "@/client/components/GoogleUpdateMarkers";
import { ChartTip, type Day } from "./ChartTip";
import {
  areaPath,
  formatDay,
  formatPeriod,
  linePath,
  scaleFor,
  type Scale,
} from "./chartMath";
import { METRICS, type MetricKey } from "./metrics";

const PAD_TOP = 10;
/** A 1px line centred on a pixel, so it draws sharp. */
const crisp = (value: number) => Math.round(value) + 0.5;
const PAD_BOTTOM = 24;
const AXIS_W = 40;

/**
 * Daily performance as lines, each metric on its own scale so a small one
 * stays readable beside a large one. With one metric the value axis shows;
 * with the comparison on, the previous period is a dashed line of the same
 * colour. Hover or arrow keys show both periods' values in a glass tooltip.
 */
export function PerformanceChart({
  trend,
  prevTrend,
  metrics,
  compare,
  label,
  height = 220,
}: {
  trend: Day[];
  prevTrend: Day[];
  metrics: MetricKey[];
  compare: boolean;
  label: string;
  height?: number;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(-1);
  const [tipAt, setTipAt] = useState<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const resize = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    resize.observe(el);
    return () => resize.disconnect();
  }, []);

  const shown = METRICS.filter((metric) => metrics.includes(metric.key));
  const single = shown.length === 1 ? shown[0] : null;
  const left = single ? AXIS_W : 0;
  const plotW = Math.max(1, width - left);
  const plotH = height - PAD_TOP - PAD_BOTTOM;
  const n = trend.length;
  const x = (index: number) =>
    left + (n <= 1 ? plotW / 2 : (index * plotW) / (n - 1));
  // Fork: Google's core and spam updates, as hairlines on the trend.
  const updates = googleUpdatesByPoint(trend.map((d) => d.date));

  // SVG url() references need a plain id.
  const gradientId = `sp-area-${useId().replace(/[^\w-]/g, "")}`;
  const scales = new Map<MetricKey, Scale>();
  for (const metric of shown) {
    const values = [
      ...trend.map((day) => day[metric.key]),
      ...(compare ? prevTrend.map((day) => day[metric.key]) : []),
    ].filter((value): value is number => value != null);
    scales.set(metric.key, scaleFor(metric.key, values.length ? values : [0]));
  }

  const y = (key: MetricKey, value: number) => {
    const scale = scales.get(key);
    if (!scale) return PAD_TOP + plotH;
    const t = (value - scale.lo) / (scale.hi - scale.lo || 1);
    return PAD_TOP + (scale.invert ? t : 1 - t) * plotH;
  };
  const points = (days: Day[], key: MetricKey) =>
    days.slice(0, n).map((day, index) => {
      const value = day[key];
      return value == null ? null : { x: x(index), y: y(key, value) };
    });

  const bottom = PAD_TOP + plotH;
  const gridTicks = single
    ? (scales.get(single.key)?.ticks ?? [])
    : [0, 1 / 3, 2 / 3, 1];
  const gridY = (tick: number) =>
    single ? y(single.key, tick) : PAD_TOP + (1 - tick) * plotH;

  // Date labels that fit, counted back from the last day.
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 76))));
  const labelled = trend
    .map((day, index) => ({ day, index }))
    .filter(({ index }) => (n - 1 - index) % every === 0);

  const place = (index: number) => {
    setActive(index);
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect) return;
    const tipW = 232;
    // Its padding and date line, then a 20px row per metric (measured
    // before the new day renders, so worked out rather than read).
    const tipH = 42 + shown.length * 20;
    const px = rect.left + x(index);
    let tx = px + 14;
    if (tx + tipW > rect.right + 8) tx = px - tipW - 14;
    // Beside the crosshair, at the top or bottom of the plot, whichever is
    // further from the values it describes.
    const ys = shown.flatMap((metric) => {
      const value = trend[index]?.[metric.key];
      return value == null ? [] : [y(metric.key, value)];
    });
    const high = ys.length > 0 && Math.min(...ys) < PAD_TOP + plotH / 2;
    setTipAt({
      x: tx,
      y: rect.top + (high ? bottom - tipH : PAD_TOP),
    });
  };
  const clear = () => {
    setActive(-1);
    setTipAt(null);
  };

  const day = active >= 0 ? trend[active] : undefined;
  const prevDay = active >= 0 ? prevTrend[active] : undefined;
  const first = trend[0]?.date;
  const last = trend.at(-1)?.date;

  // What the tooltip shows, for screen readers stepping with the arrow keys.
  const spoken = day
    ? `${formatDay(day.date, true)}: ${shown
        .map((metric) => {
          const value = day[metric.key];
          const prevValue = prevDay?.[metric.key];
          const now = value == null ? "none" : metric.format(value);
          return compare && prevValue != null
            ? `${metric.short} ${now}, previous ${metric.format(prevValue)}`
            : `${metric.short} ${now}`;
        })
        .join("; ")}`
    : "";

  return (
    <>
      <div
        ref={boxRef}
        className="sp-chart"
        style={{ height }}
        tabIndex={0}
        role="img"
        aria-label={
          first && last
            ? `${label}, ${formatPeriod(first, last)}${compare ? ", with the previous period dashed" : ""}. Use the arrow keys to read each day.`
            : label
        }
        onKeyDown={(event) => {
          const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
          if (!step || n === 0) return;
          event.preventDefault();
          const next = active < 0 ? (step > 0 ? 0 : n - 1) : active + step;
          place(Math.max(0, Math.min(n - 1, next)));
        }}
        onBlur={clear}
        onPointerLeave={clear}
        onPointerMove={(event) => {
          const rect = boxRef.current?.getBoundingClientRect();
          if (!rect || n === 0) return;
          const px = event.clientX - rect.left - left;
          const index = n <= 1 ? 0 : Math.round((px / plotW) * (n - 1));
          const clamped = Math.max(0, Math.min(n - 1, index));
          if (clamped !== active) place(clamped);
        }}
      >
        {width > 0 ? (
          <svg width={width} height={height} aria-hidden>
            <defs>
              {single ? (
                <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={single.color}
                    stopOpacity={0.22}
                  />
                  <stop
                    offset="100%"
                    stopColor={single.color}
                    stopOpacity={0}
                  />
                </linearGradient>
              ) : null}
            </defs>
            {gridTicks.map((tick, index) => (
              <g key={`${tick}-${index}`}>
                {Math.abs(gridY(tick) - bottom) > 1 ? (
                  <line
                    className="sp-grid"
                    x1={left}
                    x2={width}
                    y1={crisp(gridY(tick))}
                    y2={crisp(gridY(tick))}
                  />
                ) : null}
                {single ? (
                  <text
                    className="sp-axis"
                    x={left - 10}
                    y={gridY(tick)}
                    textAnchor="end"
                    dominantBaseline="middle"
                  >
                    {single.axis(tick)}
                  </text>
                ) : null}
              </g>
            ))}
            <line
              className="sp-base"
              x1={left}
              x2={width}
              y1={crisp(bottom)}
              y2={crisp(bottom)}
            />
            {labelled.map(({ day: labelDay, index }) => {
              const at = x(index);
              const anchor =
                at - left < 24 ? "start" : width - at < 24 ? "end" : "middle";
              return (
                <text
                  key={labelDay.date}
                  className={index === active ? "sp-axis sp-on" : "sp-axis"}
                  x={at}
                  y={height - 6}
                  textAnchor={anchor}
                >
                  {formatDay(labelDay.date)}
                </text>
              );
            })}
            {trend.map((d, index) =>
              updates.has(d.date) ? (
                <line
                  key={`update-${d.date}`}
                  x1={crisp(x(index))}
                  x2={crisp(x(index))}
                  y1={PAD_TOP}
                  y2={bottom}
                  stroke="var(--o-ink-3)"
                  strokeOpacity={0.5}
                  strokeDasharray="2 3"
                />
              ) : null,
            )}
            {single && single.key !== "position" ? (
              <path
                d={areaPath(points(trend, single.key), bottom)}
                fill={`url(#${gradientId})`}
              />
            ) : null}
            {compare
              ? shown.map((metric) => (
                  <path
                    key={`prev-${metric.key}`}
                    className={
                      single ? "sp-line sp-prev" : "sp-line sp-prev sp-faint"
                    }
                    d={linePath(points(prevTrend, metric.key))}
                    style={cssVars({ "--c": metric.color })}
                  />
                ))
              : null}
            {shown.map((metric) => (
              <path
                key={metric.key}
                className="sp-line"
                d={linePath(points(trend, metric.key))}
                style={cssVars({ "--c": metric.color })}
              />
            ))}
            {/* A lone day with a value needs a dot to be seen at all. */}
            {shown.map((metric) => {
              const valued = points(trend, metric.key).filter(Boolean);
              const only = valued.length === 1 ? valued[0] : null;
              return only ? (
                <circle
                  key={`one-${metric.key}`}
                  className="sp-dot"
                  cx={only.x}
                  cy={only.y}
                  r={3}
                  style={cssVars({ "--c": metric.color })}
                />
              ) : null;
            })}
            {active >= 0 ? (
              <g>
                <line
                  className="sp-cross"
                  x1={crisp(x(active))}
                  x2={crisp(x(active))}
                  y1={PAD_TOP}
                  y2={bottom}
                />
                {shown.map((metric) => {
                  const value = trend[active]?.[metric.key];
                  const prevValue = prevTrend[active]?.[metric.key];
                  return (
                    <g
                      key={`hover-${metric.key}`}
                      style={cssVars({ "--c": metric.color })}
                    >
                      {compare && prevValue != null ? (
                        <circle
                          className="sp-dot sp-prev"
                          cx={x(active)}
                          cy={y(metric.key, prevValue)}
                          r={3}
                        />
                      ) : null}
                      {value != null ? (
                        <circle
                          className="sp-dot"
                          cx={x(active)}
                          cy={y(metric.key, value)}
                          r={3.5}
                        />
                      ) : null}
                    </g>
                  );
                })}
              </g>
            ) : null}
          </svg>
        ) : null}
        <ChartTip
          at={tipAt}
          day={day}
          prevDay={prevDay}
          metrics={shown}
          compare={compare}
          updates={day ? updates.get(day.date) : undefined}
        />
      </div>
      <span className="o-sr" aria-live="polite">
        {spoken}
      </span>
    </>
  );
}
