import { useMemo, useState } from "react";
import { FunnelSimpleIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/client/components/ui/popover";
import { fmtInt, RangeFilter, rangeText, Seg } from "@/client/components/optic";

/* Filters for the dashboard's full lists: text that a column contains, a
   number range with a histogram, or one of a few choices. */

export type TableFilter<T> =
  | {
      id: string;
      label: string;
      kind: "text";
      get: (row: T) => string;
      placeholder: string;
    }
  | {
      id: string;
      label: string;
      kind: "range";
      get: (row: T) => number | null;
      stops: number[];
      openEnded?: boolean;
      step?: string;
      format: (value: number) => string;
      presets: { label: string; min: string; max: string }[];
    }
  | {
      id: string;
      label: string;
      kind: "choice";
      get: (row: T) => string;
      options: { value: string; label: string }[];
    };

/** Text and choice filters keep one value under their id; ranges keep two. */
export type Values = Record<string, string>;

export function isActive<T>(filter: TableFilter<T>, values: Values) {
  if (filter.kind === "range")
    return Boolean(
      values[`${filter.id}.min`]?.trim() || values[`${filter.id}.max`]?.trim(),
    );
  return Boolean(values[filter.id]?.trim());
}

export function matches<T>(row: T, filters: TableFilter<T>[], values: Values) {
  return filters.every((filter) => {
    if (!isActive(filter, values)) return true;
    if (filter.kind === "text")
      return filter
        .get(row)
        .toLowerCase()
        .includes(values[filter.id].trim().toLowerCase());
    if (filter.kind === "choice") return filter.get(row) === values[filter.id];
    const value = filter.get(row);
    if (value == null) return false;
    const min = values[`${filter.id}.min`]?.trim();
    const max = values[`${filter.id}.max`]?.trim();
    if (min && value < Number(min)) return false;
    if (max && value > Number(max)) return false;
    return true;
  });
}

export function summary<T>(filter: TableFilter<T>, values: Values) {
  if (filter.kind === "text") return `“${values[filter.id].trim()}”`;
  if (filter.kind === "choice")
    return (
      filter.options.find((option) => option.value === values[filter.id])
        ?.label ?? values[filter.id]
    );
  return rangeText(
    values[`${filter.id}.min`] ?? "",
    values[`${filter.id}.max`] ?? "",
    filter.format,
  );
}

export function without<T>(filter: TableFilter<T>, values: Values): Values {
  const next = { ...values };
  delete next[filter.id];
  delete next[`${filter.id}.min`];
  delete next[`${filter.id}.max`];
  return next;
}

/** The Filter button and the sheet it opens, editing a draft of `values`. */
export function FilterControls<T>({
  rows,
  filters,
  values,
  noun,
  disabled,
  onApply,
}: {
  rows: T[];
  filters: TableFilter<T>[];
  values: Values;
  noun: { one: string; many: string };
  disabled: boolean;
  onApply: (values: Values) => void;
}) {
  const [open, setOpen] = useState(false);
  // The sheet edits a draft, so rows don't move under it while you adjust.
  const [draft, setDraft] = useState<Values>(values);
  const count = filters.filter((filter) => isActive(filter, values)).length;
  const shown = useMemo(
    () => rows.filter((row) => matches(row, filters, draft)).length,
    [rows, filters, draft],
  );
  const set = (patch: Values) =>
    setDraft((current) => ({ ...current, ...patch }));
  const apply = () => {
    onApply(draft);
    setOpen(false);
  };

  const text = filters.filter((filter) => filter.kind === "text");
  const others = filters.filter((filter) => filter.kind !== "text");

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setDraft(values);
          setOpen(true);
        } else apply();
      }}
    >
      <PopoverTrigger
        disabled={disabled}
        render={<button type="button" className="o-btn o-btn-quiet o-sm" />}
      >
        <FunnelSimpleIcon aria-hidden />
        {count > 0 ? "Edit filters" : "Filter"}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={8}
        className="o-filter-pop o-dash-filter-pop gap-0"
      >
        <div className="o-pop-h">
          <b>Filter {noun.many}</b>
          <span>Applies when you close</span>
        </div>
        <div className="o-filter-body">
          {text.length ? (
            <div className="o-fgroup">
              <div className="o-terms">
                {text.map((filter) =>
                  filter.kind === "text" ? (
                    <label key={filter.id}>
                      <span>{filter.label} contains</span>
                      <span className="o-field">
                        <MagnifyingGlassIcon aria-hidden />
                        <input
                          value={draft[filter.id] ?? ""}
                          placeholder={filter.placeholder}
                          aria-label={`${filter.label} contains`}
                          onChange={(event) =>
                            set({ [filter.id]: event.target.value })
                          }
                          onKeyDown={(event) => {
                            if (event.key === "Enter") apply();
                          }}
                        />
                      </span>
                    </label>
                  ) : null,
                )}
              </div>
            </div>
          ) : null}
          {others.map((filter) =>
            filter.kind === "range" ? (
              <RangeFilter
                key={filter.id}
                title={filter.label}
                stops={filter.stops}
                openEnded={filter.openEnded}
                step={filter.step}
                data={rows.map(filter.get)}
                min={draft[`${filter.id}.min`] ?? ""}
                max={draft[`${filter.id}.max`] ?? ""}
                format={filter.format}
                presets={filter.presets}
                onChange={(min, max) =>
                  set({ [`${filter.id}.min`]: min, [`${filter.id}.max`]: max })
                }
              />
            ) : filter.kind === "choice" ? (
              <div key={filter.id} className="o-fgroup">
                <div className="o-fgroup-h">
                  <b>{filter.label}</b>
                </div>
                <Seg
                  label={filter.label}
                  block
                  value={draft[filter.id] ?? ""}
                  onChange={(value) => set({ [filter.id]: value })}
                  options={[{ value: "", label: "Any" }, ...filter.options]}
                />
              </div>
            ) : null,
          )}
        </div>
        <div className="o-filter-foot">
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm"
            disabled={!filters.some((filter) => isActive(filter, draft))}
            onClick={() => setDraft({})}
          >
            Clear all
          </button>
          <button
            type="button"
            className="o-btn o-btn-primary o-sm"
            aria-live="polite"
            onClick={apply}
          >
            {shown === 0
              ? `No ${noun.many} match`
              : shown === rows.length
                ? `Show all ${fmtInt(shown)} ${shown === 1 ? noun.one : noun.many}`
                : `Show ${fmtInt(shown)} of ${fmtInt(rows.length)} ${noun.many}`}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
