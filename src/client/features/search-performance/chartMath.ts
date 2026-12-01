import type { MetricKey } from "./metrics";

/* Dates, scales and paths for the performance chart. */

/** "Nov 18" or "Tue, Nov 18", from a YYYY-MM-DD date in UTC. */
export function formatDay(date: string, weekday = false) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    ...(weekday ? { weekday: "short" } : {}),
  });
}

/** "Oct 31 – Nov 27" */
export function formatPeriod(start: string, end: string) {
  return `${formatDay(start)} – ${formatDay(end)}`;
}

function niceStep(raw: number) {
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  const nice =
    unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10;
  return nice * power;
}

export type Scale = {
  lo: number;
  hi: number;
  ticks: number[];
  invert: boolean;
};

/** Counts and CTR start at 0; position runs from its best rank down. */
export function scaleFor(key: MetricKey, values: number[]): Scale {
  if (key === "position") {
    const best = Math.max(1, Math.floor(Math.min(...values, 99)));
    const worst = Math.max(best + 3, Math.ceil(Math.max(...values)));
    const step = Math.max(1, niceStep((worst - best) / 3));
    const hi = best + Math.ceil((worst - best) / step) * step;
    const ticks: number[] = [];
    for (let tick = best; tick <= hi + 1e-9; tick += step) ticks.push(tick);
    return { lo: best, hi, ticks, invert: true };
  }
  const max = Math.max(0, ...values);
  // Clicks and impressions are whole numbers, so their ticks are too.
  const step =
    key === "ctr"
      ? max > 0
        ? niceStep(max / 3)
        : 0.01
      : Math.max(1, max > 0 ? niceStep(max / 3) : 1);
  const hi = Math.max(step, Math.ceil(max / step) * step);
  const ticks: number[] = [];
  for (let tick = 0; tick <= hi + 1e-9; tick += step) ticks.push(tick);
  return { lo: 0, hi, ticks, invert: false };
}

/** A line through the days that have a value; days without one are skipped. */
export function linePath(points: ({ x: number; y: number } | null)[]) {
  let d = "";
  for (const point of points) {
    if (!point) continue;
    d += `${d ? "L" : "M"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
  }
  return d;
}

/** The area under a line, down to the baseline. */
export function areaPath(
  points: ({ x: number; y: number } | null)[],
  base: number,
) {
  const valued = points.filter((point) => point !== null);
  const first = valued[0];
  const last = valued.at(-1);
  if (!first || !last) return "";
  return `${linePath(valued)}L${last.x.toFixed(1)} ${base}L${first.x.toFixed(1)} ${base}Z`;
}
