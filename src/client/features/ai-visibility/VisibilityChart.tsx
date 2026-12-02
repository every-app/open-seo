import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AiTrend } from "@/shared/ai-visibility";
import { aiDate, aiDay } from "./shared";

type Point = {
  time: number;
  mention: number | null;
  citation: number | null;
  collected: string;
};

const HEIGHT = 196;
const PAD = { left: 40, right: 16, top: 10, bottom: 26 };
const TICKS = [0, 25, 50, 75, 100];

export const SERIES = [
  { key: "mention", label: "Brand mentions", className: "av-s-mention" },
  { key: "citation", label: "Owned citations", className: "av-s-citation" },
] as const;

const hasRate = (run: AiTrend["runs"][number]) =>
  run.mentionRate !== null || run.citationRate !== null;

/**
 * One point per day, from its broadest run with eligible answers. If every
 * run that day lacks eligible answers, leave a gap.
 */
export function trendPoints(trend: AiTrend): Point[] {
  const start = Date.parse(trend.current.start);
  const widestByDay = new Map<string, AiTrend["runs"][number]>();
  // For equal coverage, prefer the latest run. A one-prompt rerun has less scope.
  for (const run of trend.runs) {
    if (Date.parse(run.createdAt) <= start) continue;

    const day = new Date(run.createdAt).toDateString();
    const previous = widestByDay.get(day);
    if (
      !previous ||
      (hasRate(run) === hasRate(previous)
        ? run.coverage.expected >= previous.coverage.expected
        : hasRate(run))
    ) {
      widestByDay.set(day, run);
    }
  }
  return [...widestByDay.values()].map((run) => ({
    time: Date.parse(run.createdAt),
    mention: run.mentionRate,
    citation: run.citationRate,
    collected: `${run.coverage.answered} of ${run.coverage.expected} answers`,
  }));
}

/**
 * Brand mention and owned citation rates over time, as two lines on a 0–100%
 * scale. Hover or arrow keys show one run in a glass tooltip.
 */
export function VisibilityChart({ points }: { points: Point[] }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(-1);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const resize = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    resize.observe(el);
    return () => resize.disconnect();
  }, []);

  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const step = points.length ? plotW / points.length : 0;
  const x = (index: number) => PAD.left + step * (index + 0.5);
  const y = (value: number) => PAD.top + plotH - (value / 100) * plotH;

  const path = (key: "mention" | "citation") => {
    let d = "";
    let open = false;
    points.forEach((point, index) => {
      const value = point[key];
      if (value == null) {
        open = false;
        return;
      }
      d += `${open ? "L" : "M"}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
      open = true;
    });
    return d;
  };
  const area = () => {
    // The fill under the mentions line, one closed shape per unbroken run.
    const shapes: string[] = [];
    let run: number[] = [];
    const flush = () => {
      if (run.length > 1) {
        const top = run
          .map(
            (i, n) =>
              `${n ? "L" : "M"}${x(i).toFixed(1)},${y(points[i]?.mention ?? 0).toFixed(1)}`,
          )
          .join("");
        shapes.push(
          `${top}L${x(run.at(-1) ?? 0).toFixed(1)},${y(0)}L${x(run[0] ?? 0).toFixed(1)},${y(0)}Z`,
        );
      }
      run = [];
    };
    points.forEach((point, index) => {
      if (point.mention == null) flush();
      else run.push(index);
    });
    flush();
    return shapes.join("");
  };

  // Label every point when they fit, else about every 90px.
  const every = Math.max(1, Math.ceil(90 / Math.max(step, 1)));
  const point = active >= 0 ? points[active] : undefined;
  const box = boxRef.current?.getBoundingClientRect();
  const tipWidth = 188;
  const tip =
    point && box
      ? {
          x: Math.min(
            Math.max(box.left + x(active) - tipWidth / 2, box.left - 8),
            box.right - tipWidth + 8,
          ),
          y:
            box.top +
            Math.min(y(point.mention ?? 0), y(point.citation ?? 0)) -
            108,
        }
      : null;

  const pick = (clientX: number) => {
    if (!box || !step) return;
    const index = Math.floor((clientX - box.left - PAD.left) / step);
    setActive(Math.max(0, Math.min(points.length - 1, index)));
  };

  return (
    <div
      ref={boxRef}
      className="av-chart"
      tabIndex={0}
      role="img"
      aria-label={`Brand mention and owned citation rate, ${points.length} ${points.length === 1 ? "run" : "runs"}${point ? `. ${aiDay(point.time)}: mentions ${point.mention ?? "–"}%, citations ${point.citation ?? "–"}%` : ""}`}
      onMouseMove={(event) => pick(event.clientX)}
      onMouseLeave={() => setActive(-1)}
      onBlur={() => setActive(-1)}
      onKeyDown={(event) => {
        const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!move) return;
        event.preventDefault();
        setActive((current) =>
          Math.max(
            0,
            Math.min(
              points.length - 1,
              current < 0 ? (move > 0 ? 0 : points.length - 1) : current + move,
            ),
          ),
        );
      }}
    >
      {width > 0 ? (
        <svg width={width} height={HEIGHT} aria-hidden>
          <defs>
            <linearGradient id="av-mention-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" className="av-fill-top" />
              <stop offset="1" className="av-fill-bottom" />
            </linearGradient>
          </defs>
          {TICKS.map((tick) => (
            <g key={tick}>
              <line
                className={tick === 0 ? "av-axis" : "av-grid"}
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(tick)}
                y2={y(tick)}
              />
              <text
                className="av-tick"
                x={PAD.left - 10}
                y={y(tick)}
                textAnchor="end"
                dominantBaseline="middle"
              >
                {tick}%
              </text>
            </g>
          ))}
          {points.map((p, index) =>
            index % every === 0 ||
            (index === points.length - 1 && points.length <= 6) ? (
              <text
                key={p.time}
                className={index === active ? "av-tick av-on" : "av-tick"}
                x={x(index)}
                y={HEIGHT - 6}
                textAnchor="middle"
              >
                {aiDay(p.time)}
              </text>
            ) : null,
          )}
          {point ? (
            <line
              className="av-guide"
              x1={x(active)}
              x2={x(active)}
              y1={PAD.top}
              y2={y(0)}
            />
          ) : null}
          <path className="av-area" d={area()} />
          {SERIES.map((series) => (
            <g key={series.key} className={series.className}>
              <path className="av-line" d={path(series.key)} />
              {points.map((p, index) => {
                const value = p[series.key];
                if (value == null) return null;
                if (points.length > 40 && index !== active) return null;
                return (
                  <circle
                    key={p.time}
                    className="av-dot"
                    cx={x(index)}
                    cy={y(value)}
                    r={index === active ? 4.5 : 3}
                  />
                );
              })}
            </g>
          ))}
        </svg>
      ) : null}
      {typeof document !== "undefined"
        ? createPortal(
            <div
              className="o-tip av-tip o-lens o-thick o-cast"
              data-glass="tip"
              data-on={tip ? "" : undefined}
              aria-hidden
              style={
                tip
                  ? { transform: `translate(${tip.x}px, ${tip.y}px)` }
                  : undefined
              }
            >
              {point ? (
                <>
                  <span className="o-t-m">
                    {aiDate(new Date(point.time).toISOString())}
                  </span>
                  {SERIES.map((series) => (
                    <span
                      key={series.key}
                      className={`av-t-row ${series.className}`}
                    >
                      <i />
                      {series.label}
                      <b>
                        {point[series.key] == null
                          ? "–"
                          : `${Math.round(point[series.key] ?? 0)}%`}
                      </b>
                    </span>
                  ))}
                  <span className="o-t-d">{point.collected}</span>
                </>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
