import { useState } from "react";
import { useStore } from "@tanstack/react-form";
import {
  parseIntentFilter,
  type KeywordFilterValues,
} from "@/client/features/keywords/keywordResearchTypes";
import { applyKeywordFiltersAndSort } from "@/client/features/keywords/hooks/useKeywordFiltering";
import type { KeywordResearchRow } from "@/types/keywords";
import type { KeywordResearchControllerState } from "@/client/features/keywords/page/types";
import { FilterPanel } from "./FilterPanel";
import {
  activeGroups,
  FILTER_GROUPS,
  FILTER_KEYS,
  type FilterGroup,
} from "./filterGroups";
import {
  FilterChip,
  FilterSheet,
  fmtCompact,
  INTENT_LABEL,
} from "@/client/components/optic";
import { rangeText } from "@/client/components/optic";
import { formatAmount, type Money } from "@/client/lib/money";
import { useMoney } from "@/client/lib/useMoney";

export function useFilterValues(controller: KeywordResearchControllerState) {
  return useStore(controller.filtersForm.store, (state) => state.values);
}

function setFields(
  controller: KeywordResearchControllerState,
  patch: Partial<KeywordFilterValues>,
) {
  for (const key of FILTER_KEYS) {
    const value = patch[key];
    if (value !== undefined) controller.filtersForm.setFieldValue(key, value);
  }
}

export function clearGroup(
  controller: KeywordResearchControllerState,
  group: FilterGroup,
) {
  setFields(
    controller,
    Object.fromEntries(FILTER_GROUPS[group].map((key) => [key, ""])),
  );
}

function groupSummary(
  group: FilterGroup,
  values: KeywordFilterValues,
  money: Money,
): [string, string] {
  switch (group) {
    case "include":
      return ["Includes", values.include];
    case "exclude":
      return ["Excludes", values.exclude];
    case "volume":
      return [
        "Volume",
        rangeText(values.minVol, values.maxVol, (n) => fmtCompact(n)),
      ];
    case "kd":
      return [
        "Difficulty",
        rangeText(values.minKd, values.maxKd, (n) => String(n)),
      ];
    case "cpc":
      return [
        "CPC",
        rangeText(values.minCpc, values.maxCpc, (n) => formatAmount(n, money)),
      ];
    case "intent": {
      const intents = parseIntentFilter(values.intents);
      return [
        "Intent",
        intents.length > 2
          ? `${intents.length} types`
          : intents.map((intent) => INTENT_LABEL[intent]).join(", "),
      ];
    }
  }
}

/**
 * For an empty filtered table: the one filter whose removal brings back the
 * most keywords, and how many.
 */
export function bestFilterToRemove(
  rows: KeywordResearchRow[],
  values: KeywordFilterValues,
  money: Money,
): { group: FilterGroup; label: string; gain: number } | null {
  let best: { group: FilterGroup; label: string; gain: number } | null = null;
  for (const group of activeGroups(values)) {
    const without = {
      ...values,
      ...Object.fromEntries(FILTER_GROUPS[group].map((key) => [key, ""])),
    };
    const gain = applyKeywordFiltersAndSort({
      rows,
      money,
      filters: without,
      sortField: "searchVolume",
      sortDir: "desc",
    }).length;
    if (gain > 0 && (!best || gain > best.gain)) {
      const [name, value] = groupSummary(group, values, money);
      best = { group, label: `${name} ${value}`, gain };
    }
  }
  return best;
}

/** The applied filters as chips, and the Filter button that edits them. */
export function FilterControls({
  controller,
}: {
  controller: KeywordResearchControllerState;
}) {
  const values = useFilterValues(controller);
  const money = useMoney();
  const [open, setOpen] = useState(false);
  // The sheet edits a draft. The table only changes when the sheet closes, so
  // rows don't jump around under it while you adjust.
  const [draft, setDraft] = useState<KeywordFilterValues>(values);
  const groups = activeGroups(values);

  const openSheet = () => {
    setDraft(values);
    // Bring the table up under the search bar first, so the sheet opens below
    // its button with the table in view.
    document
      .querySelector(".o-results")
      ?.scrollIntoView({ block: "start", behavior: "instant" });
    setOpen(true);
  };
  const applyAndClose = () => {
    setFields(controller, draft);
    setOpen(false);
  };

  return (
    <div className="o-filters">
      {groups.map((group) => {
        const [name, value] = groupSummary(group, values, money);
        return (
          <FilterChip
            key={group}
            name={name}
            value={value}
            onEdit={openSheet}
            onRemove={() => clearGroup(controller, group)}
          />
        );
      })}
      <FilterSheet
        open={open}
        onOpen={openSheet}
        onClose={applyAndClose}
        active={groups.length}
      >
        <FilterPanel
          rows={controller.rows}
          values={draft}
          onChange={(patch) =>
            setDraft((current) => ({ ...current, ...patch }))
          }
          onApply={applyAndClose}
        />
      </FilterSheet>
    </div>
  );
}
