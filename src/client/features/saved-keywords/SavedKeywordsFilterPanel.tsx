import { useMemo } from "react";
import { MinusIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import {
  fmtCompact,
  fmtInt,
  RangeFilter,
  Spinner,
} from "@/client/components/optic";
import { cpcRangeFormat, fromUsd } from "@/client/lib/money";
import { useMoney } from "@/client/lib/useMoney";
import type { SavedKeywordRow } from "@/types/keywords";
import {
  activeGroups,
  compileSavedKeywordsFilters,
  EMPTY_SAVED_KEYWORDS_FILTERS,
  matchesSavedKeywordFilters,
  type SavedKeywordsFilterValues,
} from "./savedKeywordsFilterTypes";

const VOLUME_STOPS = [
  0, 10, 50, 100, 500, 1000, 5000, 10000, 50000, 100000, 500000, 1000000,
];
const CPC_STOPS = [0, 0.25, 0.5, 1, 2, 3, 5, 8, 12, 20, 35, 50];
const KD_STOPS = Array.from({ length: 21 }, (_, index) => index * 5);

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
          <div className="o-terms">
            <label>
              <span>Include</span>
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
              <span>Exclude</span>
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
          data={loaded.map((row) => row.searchVolume)}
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
          data={loaded.map((row) => row.keywordDifficulty)}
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
          data={loaded.map((row) =>
            row.cpc == null ? null : fromUsd(row.cpc, money),
          )}
          min={values.minCpc}
          max={values.maxCpc}
          onChange={(min, max) => onChange({ minCpc: min, maxCpc: max })}
        />
      </div>
      <div className="o-filter-foot">
        <button
          type="button"
          className="o-btn o-btn-quiet o-sm"
          disabled={!hasAny}
          onClick={() => onChange(EMPTY_SAVED_KEYWORDS_FILTERS)}
        >
          Clear all
        </button>
        <button
          type="button"
          className="o-btn o-btn-primary o-sm"
          aria-live="polite"
          onClick={onApply}
        >
          {shown == null ? (
            <>
              <Spinner size="xs" />
              Counting keywords
            </>
          ) : shown === 0 ? (
            "No keywords match"
          ) : shown === loaded.length ? (
            `Show all ${fmtInt(shown)} keywords`
          ) : (
            `Show ${fmtInt(shown)} of ${fmtInt(loaded.length)} keywords`
          )}
        </button>
      </div>
    </>
  );
}
