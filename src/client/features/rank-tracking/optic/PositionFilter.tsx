import { rangeText } from "@/client/components/optic";

export function positionText(min: string, max: string) {
  if (max.trim() === "0") return "Not ranking";
  return rangeText(min, max, (n) => String(n));
}

/**
 * Positions are ordinal and mostly sit near the top, so a slider over 1–100
 * would spend its length on the wrong end. Bands with their counts are the
 * quick picks; the fields take an exact range. "Not ranking" means checked
 * and outside the tracked depth (stored as a maximum of 0).
 */
export function PositionFilter({
  title,
  positions,
  checked,
  depth,
  min,
  max,
  onChange,
}: {
  title: string;
  positions: (number | null)[];
  checked: number;
  depth: number;
  min: string;
  max: string;
  onChange: (min: string, max: string) => void;
}) {
  const ranked = positions.filter((p): p is number => p !== null);
  const count = (lo: number, hi: number) =>
    ranked.filter((p) => p >= lo && p <= hi).length;
  const bands = [
    { label: "Top 3", min: "", max: "3", n: count(1, 3) },
    { label: "Top 10", min: "", max: "10", n: count(1, 10) },
    { label: "11–20", min: "11", max: "20", n: count(11, 20) },
    // A tracker that looks at the top 20 can't see below it.
    ...(depth > 20
      ? [{ label: "Below 20", min: "21", max: "", n: count(21, Infinity) }]
      : []),
    {
      label: "Not ranking",
      min: "",
      max: "0",
      n: Math.max(0, checked - ranked.length),
    },
  ];
  const active = min.trim() !== "" || max.trim() !== "";
  const notRanking = max.trim() === "0";

  return (
    <div className="o-fgroup">
      <div className="o-fgroup-h">
        <b>{title}</b>
        <span className="o-hint o-tnum">
          {active ? positionText(min, max) : "Any"}
        </span>
        {active ? (
          <button type="button" onClick={() => onChange("", "")}>
            Clear
          </button>
        ) : null}
      </div>
      <div className="rt-bands">
        {bands.map((band) => {
          const on = band.min === min.trim() && band.max === max.trim();
          return (
            <button
              key={band.label}
              type="button"
              className="o-intent-opt"
              aria-pressed={on}
              disabled={band.n === 0 && !on}
              onClick={() =>
                on ? onChange("", "") : onChange(band.min, band.max)
              }
            >
              {band.label}
              <span className="o-n">{band.n}</span>
            </button>
          );
        })}
      </div>
      <div className="o-range-inputs">
        <span className="o-field">
          <input
            inputMode="numeric"
            value={notRanking ? "" : min}
            placeholder="From"
            aria-label={`${title}, from`}
            onChange={(event) =>
              onChange(
                event.target.value.replace(/\D/g, ""),
                notRanking ? "" : max,
              )
            }
          />
        </span>
        <span aria-hidden>–</span>
        <span className="o-field">
          <input
            inputMode="numeric"
            value={notRanking ? "" : max}
            placeholder="To"
            aria-label={`${title}, to`}
            onChange={(event) =>
              onChange(
                notRanking ? "" : min,
                event.target.value.replace(/\D/g, ""),
              )
            }
          />
        </span>
      </div>
    </div>
  );
}
