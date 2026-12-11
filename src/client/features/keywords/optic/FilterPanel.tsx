import { useMemo } from "react";
import { MinusIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import {
  EMPTY_FILTERS,
  KEYWORD_INTENT_ORDER,
  parseIntentFilter,
  toggleIntentFilter,
  type KeywordFilterValues,
} from "@/client/features/keywords/keywordResearchTypes";
import { applyKeywordFiltersAndSort } from "@/client/features/keywords/hooks/useKeywordFiltering";
import type { KeywordResearchRow } from "@/types/keywords";
import { activeGroups } from "./filterGroups";
import {
  cssVars,
  fmtCompact,
  fmtInt,
  intentColor,
  INTENT_LABEL,
} from "@/client/components/optic";
import { RangeFilter } from "@/client/components/optic";
import { cpcRangeFormat, fromUsd } from "@/client/lib/money";
import { useMoney } from "@/client/lib/useMoney";

const VOLUME_STOPS = [
  0, 10, 50, 100, 500, 1000, 5000, 10000, 50000, 100000, 500000, 1000000,
];
const CPC_STOPS = [0, 0.25, 0.5, 1, 2, 3, 5, 8, 12, 20, 35, 50];
const KD_STOPS = Array.from({ length: 21 }, (_, index) => index * 5);

export function FilterPanel({
  rows,
  values,
  onChange,
  onApply,
}: {
  rows: KeywordResearchRow[];
  /** The draft being edited. */
  values: KeywordFilterValues;
  onChange: (patch: Partial<KeywordFilterValues>) => void;
  onApply: () => void;
}) {
  const money = useMoney();
  // How many keywords the draft would show, before it's applied.
  const shown = useMemo(
    () =>
      applyKeywordFiltersAndSort({
        rows,
        money,
        filters: values,
        sortField: "searchVolume",
        sortDir: "desc",
      }).length,
    [rows, money, values],
  );
  const intentCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows)
      counts.set(row.intent, (counts.get(row.intent) ?? 0) + 1);
    return counts;
  }, [rows]);
  const selectedIntents = parseIntentFilter(values.intents);
  const hasAny = activeGroups(values).length > 0;

  return (
    <>
      <div className="o-pop-h">
        <b>Filter keyword ideas</b>
        <span>Applies when you close</span>
      </div>
      <div className="o-filter-body">
        <div className="o-fgroup">
          <div className="o-terms">
            <label>
              <span>Include words</span>
              <span className="o-field">
                <MagnifyingGlassIcon aria-hidden />
                <input
                  value={values.include}
                  placeholder="audit, checker"
                  aria-label="Include words, separated by commas"
                  onChange={(event) =>
                    onChange({ include: event.target.value })
                  }
                />
              </span>
            </label>
            <label>
              <span>Exclude words</span>
              <span className="o-field">
                <MinusIcon aria-hidden />
                <input
                  value={values.exclude}
                  placeholder="jobs, free"
                  aria-label="Exclude words, separated by commas"
                  onChange={(event) =>
                    onChange({ exclude: event.target.value })
                  }
                />
              </span>
            </label>
          </div>
        </div>

        <RangeFilter
          title="Search volume"
          stops={VOLUME_STOPS}
          openEnded
          data={rows.map((row) => row.searchVolume)}
          min={values.minVol}
          max={values.maxVol}
          format={(n) => fmtCompact(n)}
          onChange={(min, max) => onChange({ minVol: min, maxVol: max })}
          presets={[
            { label: "Under 1K", min: "", max: "999" },
            { label: "100+", min: "100", max: "" },
            { label: "1K+", min: "1000", max: "" },
            { label: "10K+", min: "10000", max: "" },
          ]}
        />
        <RangeFilter
          title="Keyword difficulty"
          stops={KD_STOPS}
          data={rows.map((row) => row.keywordDifficulty)}
          min={values.minKd}
          max={values.maxKd}
          format={(n) => String(n)}
          onChange={(min, max) => onChange({ minKd: min, maxKd: max })}
          presets={[
            { label: "Easy", min: "", max: "29" },
            { label: "Medium", min: "30", max: "49" },
            { label: "Hard", min: "50", max: "69" },
            { label: "Very hard", min: "70", max: "" },
          ]}
        />
        <RangeFilter
          title="Cost per click"
          {...cpcRangeFormat(money)}
          stops={CPC_STOPS}
          openEnded
          step="0.01"
          data={rows.map((row) =>
            row.cpc == null ? null : fromUsd(row.cpc, money),
          )}
          min={values.minCpc}
          max={values.maxCpc}
          onChange={(min, max) => onChange({ minCpc: min, maxCpc: max })}
        />

        <div className="o-fgroup">
          <div className="o-fgroup-h">
            <b>Search intent</b>
            <span className="o-hint">
              {selectedIntents.length > 0
                ? `${selectedIntents.length} selected`
                : "Any"}
            </span>
            {selectedIntents.length > 0 ? (
              <button type="button" onClick={() => onChange({ intents: "" })}>
                Clear
              </button>
            ) : null}
          </div>
          <div className="o-intents">
            {KEYWORD_INTENT_ORDER.filter(
              (intent) =>
                intent !== "unknown" || (intentCounts.get("unknown") ?? 0) > 0,
            ).map((intent) => {
              const on = selectedIntents.includes(intent);
              const count = intentCounts.get(intent) ?? 0;
              return (
                <button
                  key={intent}
                  type="button"
                  className="o-intent-opt"
                  aria-pressed={on}
                  disabled={count === 0 && !on}
                  onClick={() =>
                    onChange({
                      intents: toggleIntentFilter(values.intents, intent),
                    })
                  }
                >
                  <i
                    className="o-dot"
                    style={cssVars({ "--c": intentColor(intent) })}
                  />
                  {INTENT_LABEL[intent]}
                  <span className="o-n">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="o-filter-foot">
        <button
          type="button"
          className="o-btn o-btn-quiet o-sm"
          disabled={!hasAny}
          onClick={() => onChange(EMPTY_FILTERS)}
        >
          Clear all
        </button>
        <button
          type="button"
          className="o-btn o-btn-primary o-sm"
          aria-live="polite"
          onClick={onApply}
        >
          {shown === 0
            ? "No keywords match"
            : shown === rows.length
              ? `Show all ${fmtInt(shown)} keywords`
              : `Show ${fmtInt(shown)} of ${fmtInt(rows.length)} keywords`}
        </button>
      </div>
    </>
  );
}
