import { useState } from "react";
import { FunnelSimpleIcon } from "@phosphor-icons/react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/client/components/ui/popover";
import { fmtInt } from "@/client/components/optic";
import {
  EMPTY_PERFORMANCE_FILTERS,
  filterPerformanceRows,
  type PerformanceFilters,
  type PerformanceRowData,
} from "@/client/features/audit/results/AuditResultsTableFilterLogic";
import {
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
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setDraft(filters);
          // Bring the table up first, so the sheet opens under its button.
          document
            .querySelector(".o-area-audit .o-report")
            ?.scrollIntoView({ block: "start", behavior: "instant" });
        } else onApply(draft);
        setOpen(next);
      }}
    >
      <PopoverTrigger
        render={
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm"
            data-filter-trigger
          />
        }
      >
        <FunnelSimpleIcon aria-hidden />
        {hasChips ? "Edit filters" : "Filter"}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={8}
        className="o-pop o-area-audit-pop o-sheet gap-0"
      >
        <div className="o-pop-h">
          <b>Filter Lighthouse checks</b>
          <span>Applies when you close</span>
        </div>
        <div className="o-sheet-body">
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
                <button
                  type="button"
                  onClick={() => set({ maxLcpSeconds: "" })}
                >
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
        </div>
        <div className="o-filter-foot">
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm"
            disabled={draftChips === 0}
            onClick={() =>
              setDraft({ ...EMPTY_PERFORMANCE_FILTERS, query: draft.query })
            }
          >
            Clear all
          </button>
          <button
            type="button"
            className="o-btn o-btn-primary o-sm"
            aria-live="polite"
            onClick={() => {
              onApply(draft);
              setOpen(false);
            }}
          >
            {shown === 0
              ? "No checks match"
              : shown === rows.length
                ? `Show all ${fmtInt(shown)} checks`
                : `Show ${fmtInt(shown)} of ${fmtInt(rows.length)} checks`}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
