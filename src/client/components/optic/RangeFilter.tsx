import { useMemo } from "react";
import { Slider } from "@base-ui/react/slider";

export function rangeText(
  min: string,
  max: string,
  format: (n: number) => string,
) {
  const lo = min.trim() === "" ? null : Number(min);
  const hi = max.trim() === "" ? null : Number(max);
  if (lo != null && hi != null) return `${format(lo)}–${format(hi)}`;
  if (lo != null) return `≥ ${format(lo)}`;
  if (hi != null) return `≤ ${format(hi)}`;
  return "";
}

function nearestStop(stops: number[], value: number) {
  let best = 0;
  for (let i = 0; i < stops.length; i++) {
    if (Math.abs(stops[i] - value) < Math.abs(stops[best] - value)) best = i;
  }
  return best;
}

/**
 * A number range as a histogram of the current keywords with a two-thumb slider
 * under it. The thumbs snap to round values; the fields take exact ones.
 */
export function RangeFilter({
  title,
  stops,
  openEnded = false,
  data,
  min,
  max,
  format,
  onChange,
  presets,
  unit,
  step,
}: {
  title: string;
  stops: number[];
  /** The last stop means "and up". */
  openEnded?: boolean;
  data: (number | null)[];
  min: string;
  max: string;
  format: (n: number) => string;
  onChange: (min: string, max: string) => void;
  presets: { label: string; min: string; max: string }[];
  unit?: string;
  step?: string;
}) {
  const last = stops.length - 1;
  const lo = min.trim() === "" ? 0 : nearestStop(stops, Number(min));
  const hi = max.trim() === "" ? last : nearestStop(stops, Number(max));
  const bins = useMemo(() => {
    const counts = Array.from({ length: last }, () => 0);
    for (const value of data) {
      if (value == null) continue;
      let index = stops.findIndex(
        (stop, i) => i < last && value >= stop && value < stops[i + 1],
      );
      if (index < 0) index = last - 1;
      counts[index]++;
    }
    return counts;
  }, [data, last, stops]);
  const peak = Math.max(1, ...bins);
  const active = min.trim() !== "" || max.trim() !== "";
  const toValue = (index: number, end: "min" | "max") => {
    if (end === "min") return index === 0 ? "" : String(stops[index]);
    if (index === last && openEnded) return "";
    // Bins are half-open, so a max sits just under its stop.
    return String(index === last ? stops[last] : stops[index]);
  };

  return (
    <div className="o-fgroup">
      <div className="o-fgroup-h">
        <b>{title}</b>
        <span className="o-hint o-tnum">
          {active ? rangeText(min, max, format) : "Any"}
        </span>
        {active ? (
          <button type="button" onClick={() => onChange("", "")}>
            Clear
          </button>
        ) : null}
      </div>
      <div className="o-hist" data-active={active ? "" : undefined} aria-hidden>
        {bins.map((count, index) => (
          <i
            key={index}
            data-in={index >= lo && index < hi ? "" : undefined}
            style={{
              height: `${count === 0 ? 2 : Math.max(8, (count / peak) * 100)}%`,
            }}
          />
        ))}
      </div>
      <Slider.Root
        value={[lo, hi]}
        min={0}
        max={last}
        step={1}
        minStepsBetweenValues={1}
        onValueChange={(next) => {
          const [a = 0, b = last] = next;
          onChange(toValue(a, "min"), toValue(b, "max"));
        }}
      >
        <Slider.Control className="o-range">
          <Slider.Track className="o-range-track">
            <Slider.Indicator className="o-range-ind" />
            <Slider.Thumb
              index={0}
              className="o-range-thumb"
              getAriaLabel={() => `Minimum ${title.toLowerCase()}`}
              getAriaValueText={(_, value) =>
                value === 0 ? "No minimum" : format(stops[value])
              }
            />
            <Slider.Thumb
              index={1}
              className="o-range-thumb"
              getAriaLabel={() => `Maximum ${title.toLowerCase()}`}
              getAriaValueText={(_, value) =>
                value === last && openEnded
                  ? "No maximum"
                  : format(stops[value])
              }
            />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>
      <div className="o-range-inputs">
        <span className="o-field">
          {unit ? <span className="o-unit">{unit}</span> : null}
          <input
            inputMode="decimal"
            value={min}
            step={step}
            placeholder="Min"
            aria-label={`Minimum ${title.toLowerCase()}`}
            onChange={(event) =>
              onChange(event.target.value.replace(/[^\d.]/g, ""), max)
            }
          />
        </span>
        <span aria-hidden>–</span>
        <span className="o-field">
          {unit ? <span className="o-unit">{unit}</span> : null}
          <input
            inputMode="decimal"
            value={max}
            step={step}
            placeholder="Max"
            aria-label={`Maximum ${title.toLowerCase()}`}
            onChange={(event) =>
              onChange(min, event.target.value.replace(/[^\d.]/g, ""))
            }
          />
        </span>
      </div>
      <div className="o-presets">
        {presets.map((preset) => {
          const on = preset.min === min.trim() && preset.max === max.trim();
          return (
            <button
              key={preset.label}
              type="button"
              className="o-preset"
              aria-pressed={on}
              title={rangeText(preset.min, preset.max, format)}
              onClick={() =>
                on ? onChange("", "") : onChange(preset.min, preset.max)
              }
            >
              {preset.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
