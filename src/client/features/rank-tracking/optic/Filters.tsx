import { useMemo, useState } from "react";
import {
  FilterActions,
  FilterChip,
  FilterSheet,
  WordFilter,
  fmtCompact,
  rangeText,
} from "@/client/components/optic";
import { formatAmount, type Money } from "@/client/lib/money";
import { KeywordMetricFilters } from "@/client/components/KeywordMetricFilters";
import { useMoney } from "@/client/lib/useMoney";
import type { RankTrackingRow } from "@/types/schemas/rank-tracking";
import {
  applyFilters,
  EMPTY_FILTERS,
  type Filters,
} from "../RankTrackingFilters";
import type { Device } from "./positions";
import { PositionFilter, positionText } from "./PositionFilter";

const GROUPS = {
  include: ["include"],
  exclude: ["exclude"],
  desktop: ["minDesktopPos", "maxDesktopPos"],
  mobile: ["minMobilePos", "maxMobilePos"],
  volume: ["minVolume", "maxVolume"],
  kd: ["minKd", "maxKd"],
  cpc: ["minCpc", "maxCpc"],
} as const satisfies Record<string, readonly (keyof Filters)[]>;

type Group = keyof typeof GROUPS;

const GROUP_KEYS: Group[] = [
  "include",
  "exclude",
  "desktop",
  "mobile",
  "volume",
  "kd",
  "cpc",
];

function activeGroups(values: Filters): Group[] {
  return GROUP_KEYS.filter((group) =>
    GROUPS[group].some((key) => values[key].trim() !== ""),
  );
}

export function clearedGroup(values: Filters, group: Group): Filters {
  return {
    ...values,
    ...Object.fromEntries(GROUPS[group].map((key) => [key, ""])),
  };
}

function groupSummary(
  group: Group,
  v: Filters,
  money: Money,
): [string, string] {
  switch (group) {
    case "include":
      return ["Includes", v.include];
    case "exclude":
      return ["Excludes", v.exclude];
    case "desktop":
      return ["Desktop", positionText(v.minDesktopPos, v.maxDesktopPos)];
    case "mobile":
      return ["Mobile", positionText(v.minMobilePos, v.maxMobilePos)];
    case "volume":
      return ["Volume", rangeText(v.minVolume, v.maxVolume, fmtCompact)];
    case "kd":
      return ["Difficulty", rangeText(v.minKd, v.maxKd, String)];
    case "cpc":
      return [
        "CPC",
        rangeText(v.minCpc, v.maxCpc, (n) => formatAmount(n, money)),
      ];
  }
}

/** For an empty filtered table: the one filter whose removal brings back the most keywords. */
export function bestFilterToRemove(
  rows: RankTrackingRow[],
  values: Filters,
  money: Money,
) {
  let best: { group: Group; label: string; gain: number } | null = null;
  for (const group of activeGroups(values)) {
    const gain = applyFilters(rows, clearedGroup(values, group), money).length;
    if (gain > 0 && (!best || gain > best.gain)) {
      const [name, value] = groupSummary(group, values, money);
      best = { group, label: `${name} ${value}`, gain };
    }
  }
  return best;
}

/** The applied filters as chips, and the button that opens the sheet to edit them. */
export function FilterControls({
  rows,
  values,
  devices,
  depth,
  onApply,
}: {
  rows: RankTrackingRow[];
  values: Filters;
  /** How deep the tracker looks; bands below it can't happen. */
  depth: number;
  /** The devices this tracker checks; only those get a position filter. */
  devices: Device[];
  onApply: (values: Filters) => void;
}) {
  const money = useMoney();
  const [open, setOpen] = useState(false);
  // The sheet edits a draft. The table changes when it closes, so rows don't
  // jump around under it while you adjust.
  const [draft, setDraft] = useState<Filters>(values);
  const groups = activeGroups(values);

  const openSheet = () => {
    setDraft(values);
    // Bring the table up under the bar first, so the sheet opens below its
    // button with the table in view.
    document
      .querySelector(".rt-keywords")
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
            onRemove={() => onApply(clearedGroup(values, group))}
          />
        );
      })}
      <FilterSheet
        open={open}
        onOpen={openSheet}
        onClose={applyAndClose}
        active={groups.length}
        className="o-area-rank-tracking rt-filter-pop"
      >
        <FilterPanel
          rows={rows}
          values={draft}
          devices={devices}
          depth={depth}
          onChange={(patch) =>
            setDraft((current) => ({ ...current, ...patch }))
          }
          onApply={applyAndClose}
        />
      </FilterSheet>
    </div>
  );
}

function FilterPanel({
  rows,
  values,
  devices,
  depth,
  onChange,
  onApply,
}: {
  rows: RankTrackingRow[];
  values: Filters;
  devices: Device[];
  depth: number;
  onChange: (patch: Partial<Filters>) => void;
  onApply: () => void;
}) {
  const money = useMoney();
  // How many keywords the draft would show, before it's applied.
  const shown = useMemo(
    () => applyFilters(rows, values, money).length,
    [rows, values, money],
  );
  const hasAny = activeGroups(values).length > 0;

  return (
    <>
      <div className="o-pop-h">
        <b>Filter keywords</b>
        <span>Applies when you close</span>
      </div>
      <div className="o-filter-body">
        <div className="o-fgroup">
          <WordFilter
            values={values}
            onChange={onChange}
            placeholders={{ include: "audit, checker", exclude: "free, jobs" }}
          />
        </div>

        {devices.includes("desktop") ? (
          <PositionFilter
            title={devices.length > 1 ? "Desktop position" : "Position"}
            positions={rows.map((row) => row.desktop.position)}
            checked={rows.filter((row) => row.desktop.checkedAt).length}
            depth={depth}
            min={values.minDesktopPos}
            max={values.maxDesktopPos}
            onChange={(min, max) =>
              onChange({ minDesktopPos: min, maxDesktopPos: max })
            }
          />
        ) : null}
        {devices.includes("mobile") ? (
          <PositionFilter
            title={devices.length > 1 ? "Mobile position" : "Position"}
            positions={rows.map((row) => row.mobile.position)}
            checked={rows.filter((row) => row.mobile.checkedAt).length}
            depth={depth}
            min={values.minMobilePos}
            max={values.maxMobilePos}
            onChange={(min, max) =>
              onChange({ minMobilePos: min, maxMobilePos: max })
            }
          />
        ) : null}

        <KeywordMetricFilters
          rows={rows}
          money={money}
          volume={{
            min: values.minVolume,
            max: values.maxVolume,
            onChange: (minVolume, maxVolume) =>
              onChange({ minVolume, maxVolume }),
          }}
          values={values}
          onChange={onChange}
        />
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
