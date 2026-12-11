import { useState } from "react";
import { FilterChip, FilterSheet } from "@/client/components/optic";
import { useMoney } from "@/client/lib/useMoney";
import type { SavedKeywordRow } from "@/types/keywords";
import { SavedKeywordsFilterPanel } from "./SavedKeywordsFilterPanel";
import {
  activeGroups,
  groupSummary,
  withoutGroup,
  type SavedKeywordsFilterValues,
} from "./savedKeywordsFilterTypes";

/**
 * The applied filters as chips, and the Filter button that opens the sheet.
 * The sheet edits a draft, so the table doesn't change under it; closing it
 * applies the draft.
 */
export function SavedKeywordsFilters({
  values,
  onApply,
  rows,
  onOpen,
}: {
  values: SavedKeywordsFilterValues;
  onApply: (values: SavedKeywordsFilterValues) => void;
  /** Every saved keyword in the chosen tags, for the sheet's counts. */
  rows: SavedKeywordRow[] | undefined;
  /** Opening the sheet asks for `rows`. */
  onOpen: () => void;
}) {
  const money = useMoney();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(values);
  const groups = activeGroups(values);

  const openSheet = () => {
    setDraft(values);
    onOpen();
    // Bring the panel to the top first, so the sheet opens under its button
    // with the table in view.
    document
      .querySelector(".o-sk-panel")
      ?.scrollIntoView({ block: "start", behavior: "instant" });
    setOpen(true);
  };
  const applyAndClose = () => {
    if (JSON.stringify(draft) !== JSON.stringify(values)) onApply(draft);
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
            onRemove={() => onApply(withoutGroup(values, group))}
          />
        );
      })}
      <FilterSheet
        open={open}
        onOpen={openSheet}
        onClose={applyAndClose}
        active={groups.length}
        className="o-area-saved-keywords o-sk-filter-pop"
      >
        <SavedKeywordsFilterPanel
          rows={rows}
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
