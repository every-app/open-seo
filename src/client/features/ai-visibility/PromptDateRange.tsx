import { Seg } from "@/client/components/optic";

export enum PromptRange {
  Last7 = "last_7_days",
  Last28 = "last_28_days",
  Last90 = "last_90_days",
  All = "all",
  Custom = "custom",
}

export interface PromptPeriod {
  preset: PromptRange;
  start: string;
  end: string;
}

function localDate(value: Date) {
  return [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, "0"),
    String(value.getDate()).padStart(2, "0"),
  ].join("-");
}

export function promptPeriod(preset = PromptRange.Last28): PromptPeriod {
  const end = new Date();
  const start = new Date(end);
  const days =
    preset === PromptRange.Last7 ? 7 : preset === PromptRange.Last90 ? 90 : 28;
  start.setDate(start.getDate() - days + 1);
  return { preset, start: localDate(start), end: localDate(end) };
}

export function periodIsValid(period: PromptPeriod) {
  return (
    period.preset === PromptRange.All ||
    (Boolean(period.start) && Boolean(period.end) && period.start <= period.end)
  );
}

export function inPromptPeriod(createdAt: string, period: PromptPeriod) {
  if (period.preset === PromptRange.All) return true;
  if (!periodIsValid(period)) return false;
  const end = new Date(`${period.end}T00:00:00`);
  end.setDate(end.getDate() + 1);
  const time = new Date(createdAt).getTime();
  return (
    time >= new Date(`${period.start}T00:00:00`).getTime() &&
    time < end.getTime()
  );
}

/** The period a prompt's numbers cover: presets, all history, or two dates. */
export function PromptDateRange({
  value,
  onChange,
}: {
  value: PromptPeriod;
  onChange: (period: PromptPeriod) => void;
}) {
  return (
    <div className="av-range">
      <Seg
        label="Period"
        size="sm"
        value={value.preset}
        onChange={(preset) =>
          onChange(
            preset === PromptRange.Custom
              ? { ...value, preset }
              : promptPeriod(preset),
          )
        }
        options={[
          { value: PromptRange.Last7, label: "7 days" },
          { value: PromptRange.Last28, label: "28 days" },
          { value: PromptRange.Last90, label: "90 days" },
          { value: PromptRange.All, label: "All" },
          { value: PromptRange.Custom, label: "Custom" },
        ]}
      />
      {value.preset === PromptRange.Custom ? (
        <span className="av-dates">
          <label className="o-field av-date">
            <input
              type="date"
              aria-label="Period start date"
              value={value.start}
              max={value.end || undefined}
              aria-invalid={!periodIsValid(value) || undefined}
              onChange={(event) =>
                onChange({ ...value, start: event.target.value })
              }
            />
          </label>
          <span className="av-dates-to">to</span>
          <label className="o-field av-date">
            <input
              type="date"
              aria-label="Period end date"
              value={value.end}
              min={value.start || undefined}
              aria-invalid={!periodIsValid(value) || undefined}
              onChange={(event) =>
                onChange({ ...value, end: event.target.value })
              }
            />
          </label>
        </span>
      ) : null}
    </div>
  );
}
