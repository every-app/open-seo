import { useId, useState, type FormEvent, type RefObject } from "react";
import {
  CheckIcon,
  CaretDownIcon,
  InfoIcon,
  MagnifyingGlassIcon,
  UsersIcon,
  XIcon,
} from "@phosphor-icons/react";
import { cn } from "cn";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/client/components/ui/popover";
import { useIsMobile } from "@/client/hooks/use-mobile";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { applyBillingMarkupUsd } from "@/shared/billing";
import {
  RESEARCH_SCOPES,
  RESEARCH_SCOPE_DESCRIPTIONS,
  RESEARCH_SCOPE_EXAMPLES,
  RESEARCH_SCOPE_LABELS,
  type ResearchScope,
} from "@/shared/researchScope";
import { BRAND_LOOKUP_MAX_INPUT_LENGTH } from "@/types/schemas/ai-search";

/** The most competitors one Share of Voice comparison takes. */
export const MAX_COMPETITORS = 5;

/**
 * One brand lookup = 6 DataForSEO calls (aggregated_metrics + top_pages +
 * mentions_search × 2 platforms). Rounded up with headroom because
 * mentions_search is row-priced at the full 100-row sample per platform.
 */
const BRAND_LOOKUP_RAW_COST_USD = 0.85;

/**
 * Adding competitors triggers 2 extra cross_aggregated_metrics calls (one per
 * platform). Measured live (Jun 2026) at $0.101 each — $0.202 total for a
 * 4-group comparison — via `pnpm billing:brand-lookup --competitors=...`. A
 * fixed estimate, marked up once at module load exactly like the base.
 */
const BRAND_LOOKUP_COMPETITOR_RAW_COST_USD = 0.2;

// Hosted customers are billed the marked-up USD; self-hosted users pay
// DataForSEO directly at the raw rate.
const markup = (rawUsd: number) =>
  isHostedClientAuthMode() ? applyBillingMarkupUsd(rawUsd) : rawUsd;

export const LOOKUP_COST_USD = markup(BRAND_LOOKUP_RAW_COST_USD);
export const COMPETITOR_COST_USD = markup(BRAND_LOOKUP_COMPETITOR_RAW_COST_USD);

export type BrandLookupError = {
  field: "query" | "competitors";
  message: string;
};

/**
 * The search bar, thick glass across the content like Keyword Research's:
 * brand or domain · scope · competitors · cost · Search.
 */
export function BrandSearchBar({
  query,
  onQueryChange,
  scope,
  onScopeChange,
  scopeDisabledReason,
  competitors,
  onCompetitorsChange,
  competitorsOpen,
  onCompetitorsOpenChange,
  competitorSuggestions,
  onSubmit,
  validationError,
  inputRef,
}: {
  query: string;
  onQueryChange: (next: string) => void;
  scope: ResearchScope;
  onScopeChange: (next: ResearchScope) => void;
  scopeDisabledReason: string | undefined;
  competitors: string[];
  onCompetitorsChange: (next: string[]) => void;
  competitorsOpen: boolean;
  onCompetitorsOpenChange: (open: boolean) => void;
  competitorSuggestions: string[];
  onSubmit: (event: FormEvent) => void;
  validationError: BrandLookupError | null;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const isMobile = useIsMobile();
  const queryError = validationError?.field === "query";
  const cost =
    LOOKUP_COST_USD + (competitors.length > 0 ? COMPETITOR_COST_USD : 0);

  return (
    <form
      noValidate
      role="search"
      aria-label="Brand lookup"
      onSubmit={onSubmit}
    >
      <div
        className="o-search o-lens o-thick o-cast"
        data-glass="search"
        data-invalid={validationError ? "" : undefined}
      >
        <label className="o-q bl-q-field">
          <MagnifyingGlassIcon aria-hidden />
          <input
            ref={inputRef}
            value={query}
            maxLength={BRAND_LOOKUP_MAX_INPUT_LENGTH}
            placeholder={
              isMobile
                ? "A brand or domain"
                : "Enter a brand name or domain, like ahrefs.com"
            }
            aria-label="Brand name or domain"
            aria-invalid={queryError || undefined}
            aria-describedby={
              validationError ? "brand-lookup-error" : undefined
            }
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => onQueryChange(event.target.value)}
          />
        </label>
        <div className="o-search-tools">
          <span className="o-vsep" aria-hidden />
          <ScopeMenu
            value={scope}
            onChange={onScopeChange}
            disabledReason={scopeDisabledReason}
          />
          <CompetitorsField
            value={competitors}
            onChange={onCompetitorsChange}
            open={competitorsOpen}
            onOpenChange={onCompetitorsOpenChange}
            suggestions={competitorSuggestions}
            invalid={validationError?.field === "competitors"}
          />
          <span className="o-vsep" aria-hidden />
          <span
            className="bl-cost o-tnum"
            title={
              competitors.length > 0
                ? `Estimated cost: $${LOOKUP_COST_USD.toFixed(2)} for the lookup, plus about $${COMPETITOR_COST_USD.toFixed(2)} to compare competitors.`
                : `Estimated cost of one lookup. Comparing competitors adds about $${COMPETITOR_COST_USD.toFixed(2)}.`
            }
          >
            Est. ${cost.toFixed(2)}
          </span>
          <button type="submit" className="o-btn o-btn-primary">
            Search
          </button>
        </div>
      </div>
      {validationError ? (
        <p id="brand-lookup-error" role="alert" className="o-search-note o-bad">
          <InfoIcon aria-hidden />
          {validationError.message}
        </p>
      ) : (
        // Phones have no room for the estimate in the bar.
        <p className="o-search-note bl-cost-note o-tnum">
          Estimated cost ${cost.toFixed(2)}
        </p>
      )}
    </form>
  );
}

/**
 * Scope applies to domains only. For a brand name the chip stays in place,
 * greyed, so the bar doesn't reshuffle as you type.
 */
function ScopeMenu({
  value,
  onChange,
  disabledReason,
}: {
  value: ResearchScope;
  onChange: (scope: ResearchScope) => void;
  disabledReason: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={disabledReason != null}
        render={
          <button
            type="button"
            className="o-btn o-btn-quiet pe-chip bl-scope"
            aria-label={`Scope: ${RESEARCH_SCOPE_LABELS[value]}`}
            title={disabledReason}
          />
        }
      >
        <span>{RESEARCH_SCOPE_LABELS[value]}</span>
        <CaretDownIcon aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={10}
        className="o-pop pe-pop gap-0"
      >
        <div className="o-pop-h">
          <b>Scope</b>
        </div>
        <div className="o-radio-list" role="radiogroup" aria-label="Scope">
          {RESEARCH_SCOPES.map((scope) => (
            <button
              key={scope}
              type="button"
              role="radio"
              className="o-radio"
              aria-checked={scope === value}
              onClick={() => {
                onChange(scope);
                setOpen(false);
              }}
            >
              <span>
                <b>{RESEARCH_SCOPE_LABELS[scope]}</b>
                <small>
                  {RESEARCH_SCOPE_DESCRIPTIONS[scope]}
                  <span className="bl-scope-eg">
                    {RESEARCH_SCOPE_EXAMPLES[scope]}
                  </span>
                </small>
              </span>
              <CheckIcon aria-hidden />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Split typed text into competitors, keeping order and dropping repeats. */
function addCompetitors(current: string[], text: string) {
  const next = [...current];
  for (const part of text.split(",")) {
    const name = part.trim();
    if (!name) continue;
    if (next.some((item) => item.toLowerCase() === name.toLowerCase()))
      continue;
    if (next.length >= MAX_COMPETITORS) break;
    next.push(name);
  }
  return next;
}

/**
 * Up to five competitors for Share of Voice. Empty reads "Competitors"; once
 * some are set, the first shows with a count and a clear button takes the
 * chevron's place.
 */
function CompetitorsField({
  value,
  onChange,
  open,
  onOpenChange,
  suggestions,
  invalid,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  suggestions: string[];
  invalid: boolean;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const set = value.length > 0;
  const full = value.length >= MAX_COMPETITORS;
  const picks = suggestions.filter(
    (name) => !value.some((item) => item.toLowerCase() === name.toLowerCase()),
  );
  const commit = () => {
    if (!text.trim()) return;
    onChange(addCompetitors(value, text));
    setText("");
  };

  return (
    <div className="o-market">
      <Popover
        open={open}
        onOpenChange={(next) => {
          // Text typed but not yet added still counts when the popover closes.
          if (!next) commit();
          onOpenChange(next);
        }}
      >
        <PopoverTrigger
          render={
            <button
              type="button"
              className={cn(
                "o-btn o-btn-quiet pe-chip min-w-0",
                set ? "pe-chip-set" : "pe-chip-empty",
                invalid && "bl-chip-bad",
              )}
              aria-label={
                set
                  ? `Competitors: ${value.join(", ")}`
                  : "Add competitors to compare"
              }
              title={set ? value.join(", ") : undefined}
            />
          }
        >
          <UsersIcon aria-hidden />
          <span className="pe-chip-text">{set ? value[0] : "Competitors"}</span>
          {value.length > 1 ? (
            <span className="bl-chip-more o-tnum">+{value.length - 1}</span>
          ) : null}
          {set ? null : <CaretDownIcon aria-hidden />}
        </PopoverTrigger>
        <PopoverContent
          align="end"
          sideOffset={10}
          className="o-pop pe-pop bl-comp-pop gap-0"
        >
          <div className="o-pop-h">
            <b>Compare with competitors</b>
            <span className="o-tnum">
              {value.length} of {MAX_COMPETITORS}
            </span>
          </div>
          {set ? (
            <ul className="bl-comp-list">
              {value.map((name) => (
                <li key={name} className="o-chip">
                  <span className="bl-comp-name" title={name}>
                    {name}
                  </span>
                  <button
                    type="button"
                    className="o-x"
                    aria-label={`Remove ${name}`}
                    onClick={() =>
                      onChange(value.filter((item) => item !== name))
                    }
                  >
                    <XIcon aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="o-pop-field">
            <label
              className="o-field"
              htmlFor={id}
              data-disabled={full ? "" : undefined}
            >
              <UsersIcon aria-hidden />
              <input
                id={id}
                value={text}
                disabled={full}
                placeholder={
                  full
                    ? "That's the most one lookup compares"
                    : "A brand or domain, then Enter"
                }
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => {
                  const next = event.target.value;
                  // A comma adds what came before it.
                  if (next.includes(",")) {
                    onChange(addCompetitors(value, next));
                    setText("");
                  } else setText(next);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    if (text.trim()) commit();
                    else onOpenChange(false);
                  } else if (
                    event.key === "Backspace" &&
                    text === "" &&
                    value.length > 0
                  ) {
                    onChange(value.slice(0, -1));
                  }
                }}
              />
            </label>
            <p className="pe-pop-hint">
              Adds about ${COMPETITOR_COST_USD.toFixed(2)} to the lookup.
            </p>
          </div>
          {picks.length > 0 && !full ? (
            <div className="o-pop-field">
              <span className="o-pop-label">Competitors you track</span>
              <div className="pe-picks">
                {picks.map((name) => (
                  <button
                    key={name}
                    type="button"
                    className="o-preset"
                    onClick={() => onChange(addCompetitors(value, name))}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </PopoverContent>
      </Popover>
      {set ? (
        <button
          type="button"
          className="o-clear"
          aria-label="Clear competitors"
          onClick={() => onChange([])}
        >
          <XIcon aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
