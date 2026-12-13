import { useMemo } from "react";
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
  FilterActions,
  WordFilter,
  intentColor,
  INTENT_LABEL,
} from "@/client/components/optic";
import { KeywordMetricFilters } from "@/client/components/KeywordMetricFilters";
import { useMoney } from "@/client/lib/useMoney";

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
          <WordFilter values={values} onChange={onChange} />
        </div>

        <KeywordMetricFilters
          rows={rows}
          money={money}
          volume={{
            min: values.minVol,
            max: values.maxVol,
            onChange: (minVol, maxVol) => onChange({ minVol, maxVol }),
          }}
          values={values}
          onChange={onChange}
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
      <FilterActions
        active={hasAny}
        onClear={() => onChange(EMPTY_FILTERS)}
        onApply={onApply}
        shown={shown}
        total={rows.length}
        noun="keywords"
      />
    </>
  );
}
