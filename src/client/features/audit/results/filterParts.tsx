import { useId } from "react";
import { XIcon } from "@phosphor-icons/react";

/* Pieces of the audit filter sheets: one-of choices, a number range, and the
   applied filters as chips. */

export function ChoiceGroup<T extends string>({
  title,
  choices,
  value,
  onChange,
}: {
  title: string;
  choices: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="o-fgroup">
      <div className="o-fgroup-h">
        <b id={id}>{title}</b>
      </div>
      <div className="o-presets" role="radiogroup" aria-labelledby={id}>
        {choices.map((choice) => (
          <button
            key={choice.value}
            type="button"
            role="radio"
            className="o-preset"
            aria-checked={value === choice.value}
            onClick={() => onChange(choice.value)}
          >
            {choice.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const clean = (value: string) => value.replace(/[^\d.]/g, "");

export function NumberRange({
  title,
  unit,
  min,
  max,
  step,
  onChange,
}: {
  title: string;
  unit?: string;
  min: string;
  max: string;
  step?: string;
  onChange: (min: string, max: string) => void;
}) {
  const id = useId();
  return (
    <div className="o-fgroup">
      <div className="o-fgroup-h">
        <b id={id}>{title}</b>
        {min || max ? (
          <button type="button" onClick={() => onChange("", "")}>
            Clear
          </button>
        ) : null}
      </div>
      <div className="o-range-pair" role="group" aria-labelledby={id}>
        <label className="o-field">
          <input
            inputMode="decimal"
            step={step}
            value={min}
            placeholder="Min"
            aria-label={`${title}, at least`}
            onChange={(event) => onChange(clean(event.target.value), max)}
          />
          {unit ? <span className="o-unit">{unit}</span> : null}
        </label>
        <span className="o-to" aria-hidden>
          to
        </span>
        <label className="o-field">
          <input
            inputMode="decimal"
            step={step}
            value={max}
            placeholder="Max"
            aria-label={`${title}, at most`}
            onChange={(event) => onChange(min, clean(event.target.value))}
          />
          {unit ? <span className="o-unit">{unit}</span> : null}
        </label>
      </div>
    </div>
  );
}

export type FilterChip = {
  id: string;
  name: string;
  value: string;
  clear: () => void;
};

export function FilterChips({ chips }: { chips: FilterChip[] }) {
  if (chips.length === 0) return null;
  return (
    <div className="o-filters">
      {chips.map((chip) => (
        <span key={chip.id} className="o-chip">
          <button
            type="button"
            title="Edit filters"
            onClick={() =>
              document
                .querySelector<HTMLButtonElement>(
                  ".o-area-audit [data-filter-trigger]",
                )
                ?.click()
            }
          >
            <span className="o-k">{chip.name}</span>
            <span className="max-w-48 truncate">{chip.value}</span>
          </button>
          <button
            type="button"
            className="o-x"
            aria-label={`Remove ${chip.name.toLowerCase()} filter`}
            onClick={chip.clear}
          >
            <XIcon aria-hidden />
          </button>
        </span>
      ))}
    </div>
  );
}
