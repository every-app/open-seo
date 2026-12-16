import { useState } from "react";
import { CaretDownIcon, XIcon } from "@phosphor-icons/react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/client/components/ui/popover";
import {
  isDefaultOpportunityPositionRange,
  OPPORTUNITY_DEFAULT_MAX_POSITION,
  OPPORTUNITY_DEFAULT_MIN_POSITION,
  resolveOpportunityPositionRange,
  type OpportunityPositionRange,
} from "@/types/schemas/search-performance";

type Draft = { min: string; max: string };

const DEFAULT_RANGE: OpportunityPositionRange = {
  minPosition: OPPORTUNITY_DEFAULT_MIN_POSITION,
  maxPosition: OPPORTUNITY_DEFAULT_MAX_POSITION,
};

const DEFAULT_DRAFT: Draft = {
  min: String(OPPORTUNITY_DEFAULT_MIN_POSITION),
  max: String(OPPORTUNITY_DEFAULT_MAX_POSITION),
};

// Matches Domain Overview's 11–20 and 21+ presets, with 4–10 (page 1 outside
// top 3) and the default 5–20 striking-distance band.
const OPPORTUNITY_POSITION_PRESETS = [
  { label: "4–10", min: "4", max: "10" },
  { label: "5–20", min: "5", max: "20" },
  { label: "11–20", min: "11", max: "20" },
  { label: "21+", min: "21", max: "" },
] as const;

/** Compact label for buttons, chips, and headings: "5–20", "21+", "≤ 10", "5". */
export function formatPositionBand(range: OpportunityPositionRange): string {
  const { minPosition: min, maxPosition: max } =
    resolveOpportunityPositionRange(range);
  if (min !== undefined && max !== undefined) {
    return min === max ? String(min) : `${min}–${max}`;
  }
  if (min !== undefined) return `${min}+`;
  if (max !== undefined) return `≤ ${max}`;
  return `${OPPORTUNITY_DEFAULT_MIN_POSITION}–${OPPORTUNITY_DEFAULT_MAX_POSITION}`;
}

/** Prose phrasing for "Queries where your best page ranks <...>." */
export function formatPositionBandProse(
  range: OpportunityPositionRange,
): string {
  const { minPosition: min, maxPosition: max } =
    resolveOpportunityPositionRange(range);
  if (min !== undefined && max !== undefined) {
    return min === max ? `at ${min}` : `${min} to ${max}`;
  }
  if (min !== undefined) return `${min} or higher`;
  if (max !== undefined) return `≤ ${max}`;
  return `${OPPORTUNITY_DEFAULT_MIN_POSITION} to ${OPPORTUNITY_DEFAULT_MAX_POSITION}`;
}

function draftFromRange(range: OpportunityPositionRange): Draft {
  const resolved = resolveOpportunityPositionRange(range);
  return {
    min: resolved.minPosition !== undefined ? String(resolved.minPosition) : "",
    max: resolved.maxPosition !== undefined ? String(resolved.maxPosition) : "",
  };
}

function parseDraftBound(
  raw: string,
): { ok: true; value: number | undefined } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: true, value: undefined };
  // Accept dot or decimal-comma input (e.g. "4,5") without silently stripping
  // invalid characters such as "-" into a different rank.
  const normalized = /^\d+([.,]\d+)?$/.test(trimmed)
    ? trimmed.replace(",", ".")
    : "";
  const parsed = normalized ? Number(normalized) : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < 1) {
    return { ok: false, error: "Positions start at 1." };
  }
  return { ok: true, value: parsed };
}

function parseDraft(
  draft: Draft,
):
  | { ok: true; range: OpportunityPositionRange }
  | { ok: false; error: string } {
  const lo = parseDraftBound(draft.min);
  if (!lo.ok) return lo;
  const hi = parseDraftBound(draft.max);
  if (!hi.ok) return hi;
  if (lo.value !== undefined && hi.value !== undefined && lo.value > hi.value) {
    return { ok: false, error: "Min can't exceed max." };
  }
  return {
    ok: true,
    range: resolveOpportunityPositionRange({
      minPosition: lo.value,
      maxPosition: hi.value,
    }),
  };
}

function rangesEqual(
  a: OpportunityPositionRange,
  b: OpportunityPositionRange,
): boolean {
  return a.minPosition === b.minPosition && a.maxPosition === b.maxPosition;
}

/**
 * Opportunities position-band picker: a quiet button at the default 5–20,
 * promoted to a removable Optic chip when customized. Edits a draft inside the
 * popover and applies on submit or close.
 */
export function PositionRangeControl({
  range,
  onChange,
}: {
  range: OpportunityPositionRange;
  onChange: (next: OpportunityPositionRange) => void;
}) {
  const resolved = resolveOpportunityPositionRange(range);
  const isDefault = isDefaultOpportunityPositionRange(resolved);
  const label = formatPositionBand(resolved);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => draftFromRange(resolved));

  const parsed = parseDraft(draft);
  const validationError = parsed.ok ? null : parsed.error;
  const isDefaultDraft =
    parsed.ok && isDefaultOpportunityPositionRange(parsed.range);

  const openPopover = () => {
    setDraft(draftFromRange(resolved));
    setOpen(true);
  };

  const applyAndClose = () => {
    setOpen(false);
    if (!parsed.ok) return;
    if (!rangesEqual(parsed.range, resolved)) {
      onChange(parsed.range);
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => (next ? openPopover() : applyAndClose())}
    >
      {isDefault ? (
        <PopoverTrigger
          render={
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm sp-pos-btn"
              aria-label={`Position range: ${label}`}
            />
          }
        >
          <span className="sp-pos-k">Position</span>
          <span className="o-tnum">{label}</span>
          <CaretDownIcon className="sp-pos-caret" aria-hidden />
        </PopoverTrigger>
      ) : (
        <span className="o-chip sp-pos-chip">
          <PopoverTrigger
            render={
              <button
                type="button"
                title="Edit position range"
                aria-label={`Position range: ${label}`}
              />
            }
          >
            <span className="o-k">Position</span>
            <span className="o-tnum">{label}</span>
          </PopoverTrigger>
          <button
            type="button"
            className="o-x"
            aria-label="Reset position range to 5–20"
            onClick={() => {
              setOpen(false);
              onChange(DEFAULT_RANGE);
            }}
          >
            <XIcon aria-hidden />
          </button>
        </span>
      )}
      <PopoverContent
        align="start"
        sideOffset={8}
        className="o-filter-pop o-area-search-performance sp-pos-pop gap-0"
      >
        <form
          className="sp-sheet"
          onSubmit={(event) => {
            event.preventDefault();
            if (!parsed.ok) return;
            applyAndClose();
          }}
        >
          <div className="o-pop-h">
            <b>Position</b>
            <span>Applies when you close</span>
          </div>
          <div className="sp-pos-body">
            <div className="o-range-inputs">
              <span className="o-field">
                <input
                  inputMode="decimal"
                  value={draft.min}
                  placeholder="Min"
                  aria-label="Minimum position"
                  aria-invalid={Boolean(validationError) || undefined}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      min: event.target.value,
                    }))
                  }
                />
              </span>
              <span aria-hidden>–</span>
              <span className="o-field">
                <input
                  inputMode="decimal"
                  value={draft.max}
                  placeholder="Max"
                  aria-label="Maximum position"
                  aria-invalid={Boolean(validationError) || undefined}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      max: event.target.value,
                    }))
                  }
                />
              </span>
            </div>
            {validationError ? (
              <p className="sp-pos-error" role="alert">
                {validationError}
              </p>
            ) : null}
            <div className="o-presets">
              {OPPORTUNITY_POSITION_PRESETS.map((preset) => {
                const on =
                  draft.min.trim() === preset.min &&
                  draft.max.trim() === preset.max;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    className="o-preset"
                    aria-pressed={on}
                    onClick={() =>
                      setDraft({ min: preset.min, max: preset.max })
                    }
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="o-filter-foot">
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm"
              disabled={isDefaultDraft}
              onClick={() => setDraft(DEFAULT_DRAFT)}
            >
              Reset
            </button>
            <button
              type="submit"
              className="o-btn o-btn-primary o-sm"
              disabled={Boolean(validationError)}
            >
              Apply
            </button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
