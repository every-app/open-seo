import { useState } from "react";
import {
  EMPTY_PERFORMANCE_FILTERS,
  filterPerformanceRows,
  type PerformanceFilters,
  type PerformanceRowData,
} from "@/client/features/audit/results/AuditResultsTableFilterLogic";
import {
  AuditFilterSheet,
  ChoiceGroup,
  NumberRange,
  type FilterChip,
} from "@/client/features/audit/results/filterParts";

const DEVICE_CHOICES = [
  { value: "all", label: "Both" },
  { value: "mobile", label: "Mobile" },
  { value: "desktop", label: "Desktop" },
] as const;

const STATUS_CHOICES = [
  { value: "all", label: "Any" },
  { value: "ok", label: "Finished" },
  { value: "failed", label: "Failed" },
] as const;

function range(min: string, max: string) {
  if (min && max) return `${min}–${max}`;
  return min ? `${min}+` : `up to ${max}`;
}

export function chipsFor(
  filters: PerformanceFilters,
  set: (patch: Partial<PerformanceFilters>) => void,
): FilterChip[] {
  const chips: FilterChip[] = [];
  if (filters.device !== "all")
    chips.push({
      id: "device",
      name: "Device",
      value: filters.device === "mobile" ? "Mobile" : "Desktop",
      clear: () => set({ device: "all" }),
    });
  if (filters.status !== "all")
    chips.push({
      id: "status",
      name: "Check",
      value: filters.status === "ok" ? "Finished" : "Failed",
      clear: () => set({ status: "all" }),
    });
  if (filters.minPerf || filters.maxPerf)
    chips.push({
      id: "perf",
      name: "Performance",
      value: range(filters.minPerf, filters.maxPerf),
      clear: () => set({ minPerf: "", maxPerf: "" }),
    });
  if (filters.minSeo || filters.maxSeo)
    chips.push({
      id: "seo",
      name: "SEO",
      value: range(filters.minSeo, filters.maxSeo),
      clear: () => set({ minSeo: "", maxSeo: "" }),
    });
  if (filters.maxLcpSeconds)
    chips.push({
      id: "lcp",
      name: "LCP",
      value: `up to ${filters.maxLcpSeconds} s`,
      clear: () => set({ maxLcpSeconds: "" }),
    });
  return chips;
}

export function PerformanceFilterSheet({
  rows,
  filters,
  hasChips,
  onApply,
}: {
  rows: PerformanceRowData[];
  filters: PerformanceFilters;
  hasChips: boolean;
  onApply: (filters: PerformanceFilters) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(filters);
  const set = (patch: Partial<PerformanceFilters>) =>
    setDraft((current) => ({ ...current, ...patch }));
  const shown = filterPerformanceRows(rows, draft).length;
  const draftChips = chipsFor(draft, set).length;

  return (
    <AuditFilterSheet
      title="Lighthouse checks"
      noun="checks"
      open={open}
      hasChips={hasChips}
      active={draftChips > 0}
      shown={shown}
      total={rows.length}
      onOpen={() => {
        setDraft(filters);
        setOpen(true);
      }}
      onApply={() => {
        onApply(draft);
        setOpen(false);
      }}
      onClear={() =>
        setDraft({ ...EMPTY_PERFORMANCE_FILTERS, query: draft.query })
      }
    >
      <ChoiceGroup
        title="Device"
        choices={DEVICE_CHOICES}
        value={draft.device}
        onChange={(device) => set({ device })}
      />
      <ChoiceGroup
        title="Check"
        choices={STATUS_CHOICES}
        value={draft.status}
        onChange={(status) => set({ status })}
      />
      <NumberRange
        title="Performance score"
        min={draft.minPerf}
        max={draft.maxPerf}
        onChange={(minPerf, maxPerf) => set({ minPerf, maxPerf })}
      />
      <NumberRange
        title="SEO score"
        min={draft.minSeo}
        max={draft.maxSeo}
        onChange={(minSeo, maxSeo) => set({ minSeo, maxSeo })}
      />
      <div className="o-fgroup">
        <div className="o-fgroup-h">
          <b>Largest Contentful Paint</b>
          {draft.maxLcpSeconds ? (
            <button type="button" onClick={() => set({ maxLcpSeconds: "" })}>
              Clear
            </button>
          ) : null}
        </div>
        <label className="o-field o-lcp-field">
          <span className="o-unit">At most</span>
          <input
            inputMode="decimal"
            value={draft.maxLcpSeconds}
            placeholder="2.5"
            aria-label="Largest Contentful Paint, at most, in seconds"
            onChange={(event) =>
              set({
                maxLcpSeconds: event.target.value.replace(/[^\d.]/g, ""),
              })
            }
          />
          <span className="o-unit">seconds</span>
        </label>
      </div>
    </AuditFilterSheet>
  );
}
