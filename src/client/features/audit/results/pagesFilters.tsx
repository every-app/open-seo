import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FunnelSimpleIcon } from "@phosphor-icons/react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/client/components/ui/popover";
import { fmtInt } from "@/client/components/optic";
import { getAuditPages } from "@/serverFunctions/audit";
import {
  EMPTY_PAGES_FILTERS,
  toPagesQuery,
  type PagesFilters,
} from "@/client/features/audit/results/AuditResultsTableFilterLogic";
import type { AuditRef } from "@/client/features/audit/results/issueData";
import {
  ChoiceGroup,
  NumberRange,
  type FilterChip,
} from "@/client/features/audit/results/filterParts";

const STATUS_CHOICES = [
  { value: "all", label: "Any" },
  { value: "ok", label: "2xx" },
  { value: "redirect", label: "3xx" },
  { value: "error", label: "4xx and 5xx" },
  { value: "missing", label: "No status" },
] as const;

const FETCH_CHOICES = [
  { value: "all", label: "Any" },
  { value: "ok", label: "Read" },
  { value: "error", label: "Failed" },
  { value: "blocked", label: "Blocked" },
  { value: "rate_limited", label: "Rate limited" },
] as const;

const ALT_CHOICES = [
  { value: "all", label: "Any" },
  { value: "yes", label: "Missing alt text" },
  { value: "no", label: "All have alt text" },
] as const;

function labelOf<T extends string>(
  choices: readonly { value: T; label: string }[],
  value: T,
) {
  return choices.find((choice) => choice.value === value)?.label ?? value;
}

function rangeLabel(min: string, max: string, unit: string) {
  if (min && max) return `${min}–${max}${unit}`;
  if (min) return `${min}${unit}+`;
  return `up to ${max}${unit}`;
}

export function chipsFor(
  filters: PagesFilters,
  set: (patch: Partial<PagesFilters>) => void,
): FilterChip[] {
  const chips: FilterChip[] = [];
  if (filters.status !== "all")
    chips.push({
      id: "status",
      name: "Status",
      value: labelOf(STATUS_CHOICES, filters.status),
      clear: () => set({ status: "all" }),
    });
  if (filters.fetchClass !== "all")
    chips.push({
      id: "fetch",
      name: "Crawl",
      value: labelOf(FETCH_CHOICES, filters.fetchClass),
      clear: () => set({ fetchClass: "all" }),
    });
  if (filters.missingAlt !== "all")
    chips.push({
      id: "alt",
      name: "Images",
      value: labelOf(ALT_CHOICES, filters.missingAlt),
      clear: () => set({ missingAlt: "all" }),
    });
  if (filters.minWords || filters.maxWords)
    chips.push({
      id: "words",
      name: "Words",
      value: rangeLabel(filters.minWords, filters.maxWords, ""),
      clear: () => set({ minWords: "", maxWords: "" }),
    });
  if (filters.minResponseMs || filters.maxResponseMs)
    chips.push({
      id: "speed",
      name: "Response",
      value: rangeLabel(filters.minResponseMs, filters.maxResponseMs, " ms"),
      clear: () => set({ minResponseMs: "", maxResponseMs: "" }),
    });
  return chips;
}

export function PagesFilterSheet({
  auditRef,
  filters,
  hasChips,
  totalCount,
  onApply,
}: {
  auditRef: AuditRef;
  filters: PagesFilters;
  hasChips: boolean;
  totalCount: number;
  onApply: (filters: PagesFilters) => void;
}) {
  const [open, setOpen] = useState(false);
  // The sheet edits a draft; the table changes when it closes.
  const [draft, setDraft] = useState(filters);
  const set = (patch: Partial<PagesFilters>) =>
    setDraft((current) => ({ ...current, ...patch }));
  const countQuery = useQuery({
    queryKey: ["audit-pages-count", auditRef, draft],
    enabled: open,
    placeholderData: keepPreviousData,
    queryFn: async () =>
      (
        await getAuditPages({
          data: { ...auditRef, ...toPagesQuery(draft), page: 1, pageSize: 1 },
        })
      ).totalCount,
  });
  const shown = countQuery.data;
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
          <b>Filter pages</b>
          <span>Applies when you close</span>
        </div>
        <div className="o-sheet-body">
          <ChoiceGroup
            title="Status"
            choices={STATUS_CHOICES}
            value={draft.status}
            onChange={(status) => set({ status })}
          />
          <ChoiceGroup
            title="Crawl result"
            choices={FETCH_CHOICES}
            value={draft.fetchClass}
            onChange={(fetchClass) => set({ fetchClass })}
          />
          <ChoiceGroup
            title="Images"
            choices={ALT_CHOICES}
            value={draft.missingAlt}
            onChange={(missingAlt) => set({ missingAlt })}
          />
          <NumberRange
            title="Words"
            min={draft.minWords}
            max={draft.maxWords}
            onChange={(minWords, maxWords) => set({ minWords, maxWords })}
          />
          <NumberRange
            title="Response time"
            unit="ms"
            min={draft.minResponseMs}
            max={draft.maxResponseMs}
            onChange={(minResponseMs, maxResponseMs) =>
              set({ minResponseMs, maxResponseMs })
            }
          />
        </div>
        <div className="o-filter-foot">
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm"
            disabled={draftChips === 0}
            onClick={() =>
              setDraft({ ...EMPTY_PAGES_FILTERS, query: draft.query })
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
            {shown == null
              ? "Show pages"
              : shown === 0
                ? "No pages match"
                : shown === totalCount
                  ? `Show all ${fmtInt(shown)} pages`
                  : `Show ${fmtInt(shown)} of ${fmtInt(totalCount)} pages`}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

const GHOST = [44, 30, 52, 38, 48, 34];

export function PagesGhost() {
  return (
    <div
      className="o-tbl o-skeleton o-pages-ghost"
      aria-busy
      aria-label="Loading pages"
    >
      {GHOST.map((width, index) => (
        <div key={index} className="o-row" aria-hidden>
          <span className="o-cell">
            <span className="o-ghost" style={{ width: `${width}%` }} />
          </span>
          <span className="o-cell">
            <span className="o-ghost" style={{ width: 34, height: 14 }} />
          </span>
          <span className="o-cell">
            <span className="o-ghost" style={{ width: `${width + 20}%` }} />
          </span>
          <span className="o-cell">
            <span
              className="o-ghost"
              style={{ width: 40, marginLeft: "auto" }}
            />
          </span>
        </div>
      ))}
    </div>
  );
}
