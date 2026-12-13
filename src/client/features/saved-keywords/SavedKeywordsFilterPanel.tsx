import { useMemo } from "react";
import { FilterActions, WordFilter, Spinner } from "@/client/components/optic";
import { KeywordMetricFilters } from "@/client/components/KeywordMetricFilters";
import { useMoney } from "@/client/lib/useMoney";
import type { SavedKeywordRow } from "@/types/keywords";
import {
  activeGroups,
  compileSavedKeywordsFilters,
  EMPTY_SAVED_KEYWORDS_FILTERS,
  matchesSavedKeywordFilters,
  type SavedKeywordsFilterValues,
} from "./savedKeywordsFilterTypes";

/**
 * The filter sheet's body. It edits a draft; the apply button counts what the
 * draft would show among `rows` (every saved keyword in the chosen tags).
 */
export function SavedKeywordsFilterPanel({
  rows,
  values,
  onChange,
  onApply,
}: {
  /** Undefined while every saved keyword is still loading. */
  rows: SavedKeywordRow[] | undefined;
  values: SavedKeywordsFilterValues;
  onChange: (patch: Partial<SavedKeywordsFilterValues>) => void;
  onApply: () => void;
}) {
  const money = useMoney();
  const shown = useMemo(() => {
    if (!rows) return null;
    const filters = compileSavedKeywordsFilters(values, money);
    return rows.filter((row) => matchesSavedKeywordFilters(row, filters, []))
      .length;
  }, [rows, values, money]);
  const loaded = rows ?? [];
  const hasAny = activeGroups(values).length > 0;
  const words = [values.include, values.exclude]
    .flatMap((value) => value.split(/[,+]/))
    .filter((term) => term.trim() !== "").length;

  return (
    <>
      <div className="o-pop-h">
        <b>Filter saved keywords</b>
        <span>Applies when you close</span>
      </div>
      <div className="o-filter-body">
        <div className="o-fgroup">
          <div className="o-fgroup-h">
            <b>Words</b>
            <span className="o-hint o-tnum">
              {words === 0 ? "Any" : words === 1 ? "1 word" : `${words} words`}
            </span>
            {words > 0 ? (
              <button
                type="button"
                onClick={() => onChange({ include: "", exclude: "" })}
              >
                Clear
              </button>
            ) : null}
          </div>
          <WordFilter values={values} onChange={onChange} shortLabels />
        </div>
        <KeywordMetricFilters
          rows={loaded}
          money={money}
          volume={{
            min: values.minVol,
            max: values.maxVol,
            onChange: (minVol, maxVol) => onChange({ minVol, maxVol }),
          }}
          values={values}
          onChange={onChange}
        />
      </div>
      <FilterActions
        active={hasAny}
        onClear={() => onChange(EMPTY_SAVED_KEYWORDS_FILTERS)}
        onApply={onApply}
        shown={shown}
        total={loaded.length}
        noun="keywords"
        pendingLabel={
          <>
            <Spinner size="xs" />
            Counting keywords
          </>
        }
      />
    </>
  );
}
