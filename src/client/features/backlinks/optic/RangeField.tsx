import { Slider } from "@base-ui/react/slider";
import { rangeText } from "@/client/components/optic";

function nearestStop(stops: number[], value: number) {
  let best = 0;
  for (let i = 0; i < stops.length; i++) {
    if (Math.abs(stops[i] - value) < Math.abs(stops[best] - value)) best = i;
  }
  return best;
}

/**
 * A number range: a two-thumb slider that snaps to round values, exact fields,
 * and presets. Like the shared RangeFilter, without its histogram: these
 * filters run on the provider, so the loaded page can't show the distribution.
 */
export function RangeField({
  title,
  stops,
  openEnded = false,
  min,
  max,
  format,
  onChange,
  presets,
  step,
}: {
  title: string;
  stops: number[];
  /** The last stop means "and up". */
  openEnded?: boolean;
  min: string;
  max: string;
  format: (n: number) => string;
  onChange: (min: string, max: string) => void;
  presets: { label: string; min: string; max: string }[];
  step?: string;
}) {
  const last = stops.length - 1;
  const lo = min.trim() === "" ? 0 : nearestStop(stops, Number(min));
  const hi = max.trim() === "" ? last : nearestStop(stops, Number(max));
  const active = min.trim() !== "" || max.trim() !== "";
  const toValue = (index: number, end: "min" | "max") => {
    if (end === "min") return index === 0 ? "" : String(stops[index]);
    if (index === last && openEnded) return "";
    return String(stops[index]);
  };
  const name = title.toLowerCase();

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
        <Slider.Control className="o-range bl-range">
          <Slider.Track className="o-range-track">
            <Slider.Indicator className="o-range-ind" />
            <Slider.Thumb
              index={0}
              className="o-range-thumb"
              getAriaLabel={() => `Minimum ${name}`}
              getAriaValueText={(_, value) =>
                value === 0 ? "No minimum" : format(stops[value])
              }
            />
            <Slider.Thumb
              index={1}
              className="o-range-thumb"
              getAriaLabel={() => `Maximum ${name}`}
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
          <input
            inputMode="decimal"
            value={min}
            step={step}
            placeholder="Min"
            aria-label={`Minimum ${name}`}
            onChange={(event) =>
              onChange(event.target.value.replace(/[^\d.]/g, ""), max)
            }
          />
        </span>
        <span aria-hidden>–</span>
        <span className="o-field">
          <input
            inputMode="decimal"
            value={max}
            step={step}
            placeholder="Max"
            aria-label={`Maximum ${name}`}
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
