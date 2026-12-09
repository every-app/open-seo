import { sort } from "remeda";
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { deviceLabel, longDate, type Device } from "./positions";

export type PositionPoint = {
  device: Device;
  /** ms */
  t: number;
  position: number | null;
};

const H = 220;
const PAD_TOP = 10;
/** Room under the plot for the "not in the results" lane. */
const LANE = 36;

function niceMax(max: number, depth: number) {
  for (const step of [10, 20, 30, 50, 100]) {
    if (max <= step) return Math.min(step, depth);
  }
  return depth;
}

function ticksFor(max: number) {
  if (max <= 10) return [1, 3, 5, 10];
  if (max <= 20) return [1, 5, 10, 15, 20];
  if (max <= 30) return [1, 10, 20, 30];
  if (max <= 50) return [1, 10, 20, 30, 40, 50].filter((t) => t <= max);
  return [1, 20, 40, 60, 80, 100].filter((t) => t <= max);
}

function dateTick(ms: number, spanDays: number) {
  return new Date(ms).toLocaleDateString(
    "en-US",
    spanDays > 330
      ? { month: "short", year: "2-digit" }
      : { month: "short", day: "numeric" },
  );
}

/**
 * Position over time with 1 at the top, so a climb reads as a line going up.
 * The axis fits the keyword's own range (a keyword between 2 and 6 gets a
 * 1–10 axis, not 1–100), and checks where it was out of the tracked depth sit
 * in a lane under the plot, joined by dashes, instead of vanishing.
 */
export function PositionChart({
  points,
  depth,
  devices,
  label,
}: {
  points: PositionPoint[];
  depth: number;
  devices: Device[];
  label: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [hoverT, setHoverT] = useState<number | null>(null);
  const [tipAt, setTipAt] = useState<{ x: number; y: number } | null>(null);

  const times = useMemo(
    () => sort([...new Set(points.map((p) => p.t))], (a, b) => a - b),
    [points],
  );
  const t0 = times[0] ?? 0;
  const t1 = times.at(-1) ?? 1;
  const span = Math.max(1, t1 - t0);
  const ranked = points.filter((p) => p.position !== null);
  const yMax = niceMax(
    Math.max(1, ...ranked.map((p) => p.position ?? 1)),
    depth,
  );
  const hasLane = points.some((p) => p.position === null);
  const plotH = H - PAD_TOP - (hasLane ? LANE : 0);
  const ticks = ticksFor(yMax);

  // In viewBox units: x 0–1000, y in px.
  const x = (t: number) => ((t - t0) / span) * 1000;
  const y = (position: number | null) =>
    position === null
      ? H - (LANE - 12) / 2
      : PAD_TOP + ((position - 1) / Math.max(1, yMax - 1)) * plotH;

  const series = devices.map((device) => {
    const own = sort(
      points.filter((p) => p.device === device),
      (a, b) => a.t - b.t,
    );
    const solid: string[] = [];
    const dashed: string[] = [];
    for (let i = 1; i < own.length; i++) {
      const a = own[i - 1];
      const b = own[i];
      const seg = `M${x(a.t)},${y(a.position)}L${x(b.t)},${y(b.position)}`;
      if (a.position === null || b.position === null) dashed.push(seg);
      else solid.push(seg);
    }
    return { device, own, solid: solid.join(""), dashed: dashed.join("") };
  });

  const spanDays = span / 86_400_000;
  const xTicks = useMemo(() => {
    if (times.length <= 1) return times;
    const count = Math.min(6, times.length);
    return Array.from({ length: count }, (_, i) =>
      Math.round(t0 + (i * span) / (count - 1)),
    );
  }, [times, t0, span]);

  const showDots = times.length <= 60;
  const hovered = hoverT === null ? [] : points.filter((p) => p.t === hoverT);

  const onMove = (clientX: number) => {
    const box = boxRef.current?.querySelector(".rt-pc-plot");
    if (!box || times.length === 0) return;
    const r = box.getBoundingClientRect();
    const target = t0 + ((clientX - r.left) / r.width) * span;
    let best = times[0];
    for (const t of times)
      if (Math.abs(t - target) < Math.abs(best - target)) best = t;
    setHoverT(best);
    const px = r.left + ((best - t0) / span) * r.width;
    const width = 168;
    let left = px + 12;
    if (left + width > r.right + 8) left = px - width - 12;
    setTipAt({ x: left, y: r.top + 4 });
  };
  const clear = () => {
    setHoverT(null);
    setTipAt(null);
  };

  return (
    <div
      ref={boxRef}
      className="rt-pc"
      role="img"
      aria-label={label}
      tabIndex={0}
      onMouseLeave={clear}
      onBlur={clear}
      onKeyDown={(event) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!step || times.length === 0) return;
        event.preventDefault();
        const index =
          hoverT === null
            ? step > 0
              ? -1
              : times.length
            : times.indexOf(hoverT);
        const next =
          times[Math.max(0, Math.min(times.length - 1, index + step))];
        const box = boxRef.current?.querySelector(".rt-pc-plot");
        if (!box) return;
        const r = box.getBoundingClientRect();
        onMove(r.left + ((next - t0) / span) * r.width);
      }}
    >
      <div className="rt-pc-y" aria-hidden>
        {ticks.map((t) => (
          <span key={t} style={{ top: y(t) }}>
            {t}
          </span>
        ))}
        {hasLane ? (
          <span
            className="rt-pc-lane-label"
            style={{ top: H - (LANE - 12) / 2 }}
          >
            &gt;{depth}
          </span>
        ) : null}
      </div>
      <div
        className="rt-pc-plot"
        onMouseMove={(event) => onMove(event.clientX)}
      >
        <svg viewBox={`0 0 1000 ${H}`} preserveAspectRatio="none" aria-hidden>
          {ticks.map((t) => (
            <line
              key={t}
              className="rt-pc-grid"
              x1="0"
              x2="1000"
              y1={y(t)}
              y2={y(t)}
            />
          ))}
          {hasLane ? (
            <rect
              className="rt-pc-lane"
              x="0"
              y={H - LANE + 12}
              width="1000"
              height={LANE - 14}
              rx="0"
            />
          ) : null}
          {hoverT !== null ? (
            <line
              className="rt-pc-cross"
              x1={x(hoverT)}
              x2={x(hoverT)}
              y1="0"
              y2={H}
            />
          ) : null}
          {series.map((s) => (
            <g key={s.device} data-device={s.device}>
              <path className="rt-pc-line" d={s.solid} />
              <path className="rt-pc-line rt-pc-dash" d={s.dashed} />
            </g>
          ))}
        </svg>
        {/* Dots are HTML, so they stay round however the plot stretches. */}
        {series.map((s) =>
          s.own.map((p) =>
            showDots || p.t === hoverT ? (
              <i
                key={`${s.device}-${p.t}`}
                className="rt-pc-dot"
                data-device={s.device}
                data-out={p.position === null ? "" : undefined}
                data-on={p.t === hoverT ? "" : undefined}
                style={{ left: `${x(p.t) / 10}%`, top: y(p.position) }}
              />
            ) : null,
          ),
        )}
      </div>
      <div className="rt-pc-x" aria-hidden>
        {xTicks.map((t, i) => (
          <span
            key={t}
            style={{ left: `${x(t) / 10}%` }}
            data-edge={
              i === 0 ? "start" : i === xTicks.length - 1 ? "end" : undefined
            }
          >
            {dateTick(t, spanDays)}
          </span>
        ))}
      </div>
      {typeof document !== "undefined"
        ? createPortal(
            <div
              className="o-tip o-lens o-thick o-cast o-area-rank-tracking rt-pc-tip"
              data-glass="tip"
              data-on={hoverT !== null && tipAt ? "" : undefined}
              aria-hidden
              style={
                tipAt
                  ? { transform: `translate(${tipAt.x}px, ${tipAt.y}px)` }
                  : undefined
              }
            >
              {hoverT !== null ? (
                <>
                  <span className="o-t-m">{longDate(hoverT)}</span>
                  <ul>
                    {devices.map((device) => {
                      const p = hovered.find((h) => h.device === device);
                      return (
                        <li key={device}>
                          <i data-device={device} />
                          <span>{deviceLabel(device)}</span>
                          <b>
                            {!p
                              ? "–"
                              : p.position === null
                                ? `>${depth}`
                                : p.position}
                          </b>
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
