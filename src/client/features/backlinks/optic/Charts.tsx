import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cssVars, fmtCompact, fmtInt, Seg } from "@/client/components/optic";
import type { BacklinksOverviewData } from "../backlinksPageTypes";

const monthShort = new Intl.DateTimeFormat("en-US", { month: "short" });
const monthLong = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
});

/** History dates are calendar dates ("2026-10-31"), read as local dates. */
function toDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}
export const monthOf = (value: string) => monthShort.format(toDate(value));
export const monthYearOf = (value: string) => monthLong.format(toDate(value));

/** "Apr – Nov 2026" */
function monthRange(dates: string[]) {
  const first = dates[0];
  const last = dates.at(-1);
  if (!first || !last) return null;
  if (first === last) return monthYearOf(first);
  const sameYear = first.slice(0, 4) === last.slice(0, 4);
  return `${sameYear ? monthOf(first) : monthYearOf(first)} – ${monthYearOf(last)}`;
}

/**
 * Where a chart's glass tooltip goes: above the hovered column when there is
 * room in the plot, else beside it. Never over the bar or the chart's title.
 */
function useTip(plotRef: React.RefObject<HTMLDivElement | null>) {
  const [active, setActive] = useState(-1);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const place = (index: number) => {
    setActive(index);
    const col = plotRef.current?.children.item(index);
    const plot = plotRef.current?.getBoundingClientRect();
    if (!(col instanceof HTMLElement) || !plot) return setAt(null);
    const c = col.getBoundingClientRect();
    const top = Math.min(
      ...Array.from(col.querySelectorAll<HTMLElement>("[data-bar]")).map(
        (bar) => bar.getBoundingClientRect().top,
      ),
    );
    const width = 168;
    const height = 76;
    const above = top - 12 - height;
    if (above >= plot.top - 8) {
      const x = c.left + c.width / 2 - width / 2;
      setAt({
        x: Math.max(plot.left - 12, Math.min(x, plot.right + 12 - width)),
        y: above,
      });
      return;
    }
    let x = c.right + 6;
    if (x + width > plot.right + 24) x = c.left - width - 6;
    setAt({ x, y: Math.max(plot.top, top - 12) });
  };
  const clear = () => {
    setActive(-1);
    setAt(null);
  };
  return { active, at, place, clear };
}

function Tip({
  on,
  at,
  children,
}: {
  on: boolean;
  at: { x: number; y: number } | null;
  children: ReactNode;
}) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="o-tip o-area-backlinks bl-tip o-lens"
      data-on={on && at ? "" : undefined}
      aria-hidden
      style={at ? { transform: `translate(${at.x}px, ${at.y}px)` } : undefined}
    >
      {on ? children : null}
    </div>,
    document.body,
  );
}

function keyStep(
  event: React.KeyboardEvent,
  active: number,
  count: number,
  place: (index: number) => void,
) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const next = active < 0 ? (step > 0 ? 0 : count - 1) : active + step;
  place(Math.max(0, Math.min(count - 1, next)));
}

type GrowthMetric = "referringDomains" | "backlinks" | "rank";

export function GrowthPanel({
  trends,
  linkLabel = "Backlinks",
}: {
  trends: BacklinksOverviewData["trends"];
  linkLabel?: "Backlinks" | "Linking pages";
}) {
  const [selected, setSelected] = useState<GrowthMetric>("referringDomains");
  const labels = {
    referringDomains: "Referring domains",
    backlinks: linkLabel,
    rank: "Authority",
  };
  const options = (["referringDomains", "backlinks", "rank"] as const)
    .filter((key) => trends.some((row) => row[key] != null))
    .map((value) => ({ value, label: labels[value] }));
  const metric =
    options.find((option) => option.value === selected)?.value ??
    options[0]?.value ??
    selected;
  const available = trends.filter((row) => row[metric] != null);
  const range = monthRange(available.map((row) => row.date));
  return (
    <div className="o-trend-wrap">
      <div className="o-sub-head">
        <h3 className="o-sub-title">
          Growth{range ? <span className="o-hint">{range}</span> : null}
        </h3>
        {options.length > 1 ? (
          <Seg
            size="sm"
            label="Growth of"
            value={metric}
            onChange={setSelected}
            options={options}
          />
        ) : null}
      </div>
      <GrowthChart trends={available} metric={metric} label={labels[metric]} />
    </div>
  );
}

/** A total at the end of each month, as bars with the value over each. */
function GrowthChart({
  trends,
  metric,
  label,
}: {
  trends: BacklinksOverviewData["trends"];
  metric: GrowthMetric;
  label: string;
}) {
  const plotRef = useRef<HTMLDivElement>(null);
  const { active, at, place, clear } = useTip(plotRef);
  const points = trends.slice(-12).map((entry) => ({
    date: entry.date,
    value: entry[metric] ?? 0,
  }));
  if (points.length === 0) {
    return (
      <div className="o-chart-empty bl-chart-empty">
        No history for this site yet.
      </div>
    );
  }
  // Authority is a 0–100 score, so its bars use the whole scale.
  const max =
    metric === "rank" ? 100 : Math.max(1, ...points.map((p) => p.value));
  const point = active >= 0 ? points[active] : undefined;
  const previous = active > 0 ? points[active - 1] : undefined;
  const change = point && previous ? point.value - previous.value : null;
  const last = points.at(-1);

  return (
    <div
      className="o-chart"
      data-metric={metric}
      tabIndex={0}
      role="img"
      aria-label={`${label} at the end of each month, ${monthYearOf(points[0].date)} to ${last ? monthYearOf(last.date) : ""}. Now ${fmtInt(last?.value)}.`}
      onKeyDown={(event) => keyStep(event, active, points.length, place)}
      onBlur={clear}
      onMouseLeave={clear}
    >
      <div ref={plotRef} className="o-plot">
        {points.map((p, index) => (
          <div
            key={p.date}
            className={index === active ? "o-col o-on" : "o-col"}
            onMouseEnter={() => place(index)}
          >
            <span className="o-val">
              {metric === "rank" ? p.value : fmtCompact(p.value)}
            </span>
            <span
              className="o-bar"
              data-bar
              style={{ height: `${(p.value / max) * 82}%` }}
            />
          </div>
        ))}
      </div>
      <div className="o-xaxis" aria-hidden>
        {points.map((p, index) => (
          <span key={p.date} className={index === active ? "o-on" : undefined}>
            {monthOf(p.date)}
          </span>
        ))}
      </div>
      <Tip on={Boolean(point)} at={at}>
        {point ? (
          <>
            <span className="o-t-m">End of {monthYearOf(point.date)}</span>
            <span className="o-t-v">
              {fmtInt(point.value)}
              <small>
                {metric === "rank" ? "of 100" : label.toLowerCase()}
              </small>
            </span>
            <span className="o-t-d">
              {change == null
                ? "First month shown"
                : change === 0
                  ? `Same as ${monthOf(previous?.date ?? "")}`
                  : `${change > 0 ? "+" : "−"}${fmtInt(Math.abs(change))} vs ${monthOf(previous?.date ?? "")}`}
            </span>
          </>
        ) : null}
      </Tip>
    </div>
  );
}

export type ChangeGrain = "links" | "domains";

/**
 * Won and lost each month on one shared scale: won above the line, lost
 * below it. Leave room on both sides of the line, even in one-sided months.
 */
export function NewLostChart({
  rows,
  grain,
  linkUnit,
}: {
  rows: BacklinksOverviewData["newLostTrends"];
  grain: ChangeGrain;
  linkUnit: "links" | "pages";
}) {
  const plotRef = useRef<HTMLDivElement>(null);
  const { active, at, place, clear } = useTip(plotRef);
  const points = rows.slice(-12).map((entry) => ({
    date: entry.date,
    won:
      (grain === "links" ? entry.newBacklinks : entry.newReferringDomains) ?? 0,
    lost:
      (grain === "links" ? entry.lostBacklinks : entry.lostReferringDomains) ??
      0,
  }));
  if (points.length === 0) {
    return (
      <div className="o-chart-empty bl-chart-empty">
        No history for this site yet.
      </div>
    );
  }
  const maxWon = Math.max(0, ...points.map((p) => p.won));
  const maxLost = Math.max(0, ...points.map((p) => p.lost));
  // Reserve at least 10% of the plot on each side. Pad the smaller range
  // to 1/9 of the larger so the bars and the baseline use the same scale.
  const minRange = Math.max(1, maxWon, maxLost) / 9;
  const wonRange = Math.max(maxWon, minRange);
  const lostRange = Math.max(maxLost, minRange);
  const wonShare = wonRange / (wonRange + lostRange);
  const noun = grain === "links" ? linkUnit : "domains";
  const point = active >= 0 ? points[active] : undefined;

  return (
    <div
      className="o-chart bl-nl"
      tabIndex={0}
      role="img"
      aria-label={`${noun} won and lost each month, ${monthYearOf(points[0].date)} to ${monthYearOf(points.at(-1)?.date ?? points[0].date)}.`}
      onKeyDown={(event) => keyStep(event, active, points.length, place)}
      onBlur={clear}
      onMouseLeave={clear}
      style={cssVars({ "--won": `${wonShare * 100}%` })}
    >
      <div ref={plotRef} className="o-plot bl-nl-plot">
        {points.map((p, index) => (
          <div
            key={p.date}
            className={index === active ? "bl-nl-col o-on" : "bl-nl-col"}
            onMouseEnter={() => place(index)}
          >
            <span className="bl-nl-up">
              <i
                data-bar
                className="bl-won"
                style={{ height: `${(p.won / wonRange) * 100}%` }}
              />
            </span>
            <span className="bl-nl-down">
              <i
                data-bar
                className="bl-lost"
                style={{ height: `${(p.lost / lostRange) * 100}%` }}
              />
            </span>
          </div>
        ))}
      </div>
      <div className="o-xaxis" aria-hidden>
        {points.map((p, index) => (
          <span key={p.date} className={index === active ? "o-on" : undefined}>
            {monthOf(p.date)}
          </span>
        ))}
      </div>
      <Tip on={Boolean(point)} at={at}>
        {point ? (
          <>
            <span className="o-t-m">{monthYearOf(point.date)}</span>
            <span className="o-t-v bl-t-won">
              +{fmtInt(point.won)}
              <small>won</small>
            </span>
            <span className="o-t-v bl-t-lost">
              −{fmtInt(point.lost)}
              <small>lost</small>
            </span>
          </>
        ) : null}
      </Tip>
    </div>
  );
}
