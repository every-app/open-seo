import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cssVars, fmtInt } from "@/client/components/optic";
import { useWidth } from "@/client/hooks/useWidth";
import { longDate } from "./positions";

export type DistributionPoint = {
  checkedAt: number;
  top3: number;
  top4to10: number;
  top11to20: number;
  notRanking: number;
  notChecked: number;
};

const BUCKETS = [
  { key: "top3", label: "Top 3" },
  { key: "top4to10", label: "4–10" },
  { key: "top11to20", label: "11–20" },
  { key: "notRanking", label: "Below 20" },
  // Missing data, not a ranking: hatched, so it never reads as lost positions.
  { key: "notChecked", label: "Not checked" },
] as const;

type BucketKey = (typeof BUCKETS)[number]["key"];

function total(point: DistributionPoint) {
  return BUCKETS.reduce((sum, bucket) => sum + point[bucket.key], 0);
}

/** Leave room for a full date, including on narrow plots. */
function labelIndexes(count: number, width: number) {
  const slots = Math.max(2, Math.floor(width / 54));
  if (count <= Math.min(8, slots))
    return new Set(Array.from({ length: count }, (_, i) => i));
  const steps = Math.min(
    5,
    slots - 1,
    Math.floor((count - 1) / Math.ceil(count / slots)),
  );
  const set = new Set<number>();
  for (let i = 0; i <= steps; i++)
    set.add(Math.round((i * (count - 1)) / steps));
  return set;
}

function tick(ms: number) {
  return new Date(ms).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

/**
 * Every check as one stacked bar: how many keywords sat in each band of
 * positions. The best band sits on the baseline, where change is easiest to
 * read. Long histories narrow the bars until they touch, so two years of
 * daily checks still fit.
 */
export function DistributionChart({
  points,
  label,
}: {
  points: DistributionPoint[];
  label: string;
}) {
  const [active, setActive] = useState(-1);
  const [tipAt, setTipAt] = useState<{ x: number; y: number } | null>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const peak = useMemo(() => Math.max(1, ...points.map(total)), [points]);
  const plotWidth = useWidth(plotRef);
  const labels = useMemo(
    () => labelIndexes(points.length, plotWidth),
    [points.length, plotWidth],
  );
  const dense = points.length > 60;
  const barWidth =
    points.length > 60 ? "100%" : points.length > 24 ? "72%" : "min(56%, 36px)";

  const place = (index: number) => {
    setActive(index);
    const plot = plotRef.current;
    const col = plot?.children.item(index);
    if (!plot || !(col instanceof HTMLElement)) return setTipAt(null);
    const c = col.getBoundingClientRect();
    const p = plot.getBoundingClientRect();
    const width = 188;
    let x = c.right + 8;
    if (x + width > p.right + 12) x = c.left - width - 8;
    setTipAt({ x: Math.max(p.left - 12, x), y: p.top });
  };
  const clear = () => {
    setActive(-1);
    setTipAt(null);
  };

  const point = active >= 0 ? points[active] : undefined;
  const last = points.at(-1);

  return (
    <div
      className="rt-dist"
      tabIndex={0}
      role="img"
      aria-label={
        last
          ? `${label}. Latest check, ${longDate(last.checkedAt)}: ${BUCKETS.map((b) => `${b.label} ${last[b.key]}`).join(", ")}.`
          : label
      }
      data-dense={dense ? "" : undefined}
      style={cssVars({ "--rt-bar-w": barWidth })}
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
      <div
        ref={plotRef}
        className="rt-dist-plot"
        data-active={active >= 0 ? "" : undefined}
      >
        {points.map((p, index) => (
          <div
            key={p.checkedAt}
            className="rt-dist-col"
            data-on={index === active ? "" : undefined}
            onMouseEnter={() => place(index)}
          >
            <div
              className="rt-dist-bar"
              style={{ height: `${(total(p) / peak) * 100}%` }}
            >
              {BUCKETS.map((bucket) =>
                p[bucket.key] > 0 ? (
                  <i
                    key={bucket.key}
                    data-b={bucket.key}
                    style={{ flexGrow: p[bucket.key] }}
                  />
                ) : null,
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="rt-dist-x" aria-hidden>
        {points.map((p, index) => (
          <span key={p.checkedAt} data-on={index === active ? "" : undefined}>
            {labels.has(index) ? tick(p.checkedAt) : ""}
          </span>
        ))}
      </div>
      {typeof document !== "undefined"
        ? createPortal(
            <div
              className="o-tip o-lens o-area-rank-tracking rt-dist-tip"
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
                  <span className="o-t-m">{longDate(point.checkedAt)}</span>
                  <ul>
                    {BUCKETS.map((bucket) => (
                      <li
                        key={bucket.key}
                        data-zero={point[bucket.key] === 0 ? "" : undefined}
                      >
                        <i data-b={bucket.key} />
                        <span>{bucket.label}</span>
                        <b>{fmtInt(point[bucket.key])}</b>
                      </li>
                    ))}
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

export function BucketLegend() {
  return (
    <ul className="rt-legend" aria-label="Position bands">
      {BUCKETS.map((bucket) => (
        <li
          key={bucket.key}
          title={
            bucket.key === "notChecked"
              ? "No result from Google on this check"
              : bucket.key === "notRanking"
                ? "Ranking below 20, or not in the results"
                : undefined
          }
        >
          <i data-b={bucket.key satisfies BucketKey} />
          {bucket.label}
        </li>
      ))}
    </ul>
  );
}
