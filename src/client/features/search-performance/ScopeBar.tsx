import { useState } from "react";
import { FunnelSimpleIcon, XIcon } from "@phosphor-icons/react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/client/components/ui/popover";
import { Seg, Spinner } from "@/client/components/optic";
import {
  effectiveSearchScope,
  SEARCH_PERFORMANCE_RANGES,
  searchSupportsDevice,
  searchSupportsQueries,
  searchTypeSupportsGenerativeAi,
  type SearchPerformanceDateRange,
  type SearchPerformanceSearch,
} from "@/types/schemas/search-performance";
import { countryName } from "./countries";
import {
  AiSearchLabel,
  BRAND_LABELS,
  DEVICE_LABELS,
  draftFromSearch,
  FilterSheet,
  SCOPE_LABELS,
  searchFromDraft,
  TYPE_LABELS,
  type FilterDraft,
} from "./FilterSheet";
import { formatPeriod } from "./chartMath";
import type { Report } from "./SearchPerformanceColumns";

export const RANGE_LABELS: Record<SearchPerformanceDateRange, string> = {
  last_7_days: "7 days",
  last_28_days: "28 days",
  last_3_months: "3 months",
};

const FILTER_KEYS = [
  "type",
  "scope",
  "device",
  "country",
  "brand",
  "pageText",
  "pageMatch",
  "queryText",
  "queryMatch",
] as const;

type Chip = {
  id: string;
  name: string;
  value: string;
  clear: Partial<SearchPerformanceSearch>;
};

/** The filters the report actually uses, as chips. Scope has its own toggle in
 *  the bar alongside the date range, so it doesn't repeat as a chip. */
function appliedChips(search: SearchPerformanceSearch): Chip[] {
  const type = search.type ?? "web";
  const scope = effectiveSearchScope(type, search.scope);
  const hasQueries = searchSupportsQueries(type, scope);
  const chips: Chip[] = [];
  if (type !== "web")
    chips.push({
      id: "type",
      name: "Search type",
      value: TYPE_LABELS[type],
      clear: { type: undefined, tab: undefined },
    });
  if (search.device && searchSupportsDevice(type))
    chips.push({
      id: "device",
      name: "Device",
      value: DEVICE_LABELS[search.device],
      clear: { device: undefined },
    });
  if (search.country)
    chips.push({
      id: "country",
      name: "Country",
      value: countryName(search.country),
      clear: { country: undefined },
    });
  if (search.brand && hasQueries && !search.queryText)
    chips.push({
      id: "brand",
      name: "Queries",
      value: BRAND_LABELS[search.brand],
      clear: { brand: undefined },
    });
  if (search.pageText)
    chips.push({
      id: "page",
      name: search.pageMatch === "equals" ? "Page is" : "Page contains",
      value: search.pageText,
      clear: { pageText: undefined, pageMatch: undefined },
    });
  if (search.queryText && hasQueries)
    chips.push({
      id: "query",
      name: search.queryMatch === "equals" ? "Query is" : "Query contains",
      value: search.queryText,
      clear: { queryText: undefined, queryMatch: undefined },
    });
  return chips;
}

export function filterCount(search: SearchPerformanceSearch) {
  return appliedChips(search).length;
}

/**
 * The report's scope, above everything: the date range, the filters
 * in use as chips, and the Filter button that edits them all as a draft.
 */
export function ScopeBar({
  search,
  report,
  fetching,
  onSearchChange,
}: {
  search: SearchPerformanceSearch;
  /** The loaded report: its dates, countries and brand split. */
  report: Report | undefined;
  fetching: boolean;
  onSearchChange: (update: Partial<SearchPerformanceSearch>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<FilterDraft>(() =>
    draftFromSearch(search),
  );
  const chips = appliedChips(search);
  const type = search.type ?? "web";
  const supportsAi = searchTypeSupportsGenerativeAi(type);
  const scope = effectiveSearchScope(type, search.scope);
  // Google doesn't split this property's queries by brand.
  const brandAvailable =
    report?.brandClassified !== false || report.totals.impressions === 0;

  const openSheet = () => {
    setDraft(draftFromSearch(search));
    setOpen(true);
  };
  const applyAndClose = () => {
    setOpen(false);
    const update = searchFromDraft(draft, search);
    const changed = FILTER_KEYS.some((key) => update[key] !== search[key]);
    if (changed) onSearchChange(update);
  };

  return (
    <div className="sp-scope o-lens">
      <Seg
        label="Search scope"
        value={scope}
        onChange={(next) =>
          onSearchChange({
            scope: next === "overall" ? undefined : next,
            tab: undefined,
            page: undefined,
          })
        }
        options={[
          { value: "overall" as const, label: SCOPE_LABELS.overall },
          {
            value: "generativeAi" as const,
            label: <AiSearchLabel />,
            disabled: !supportsAi,
          },
        ]}
      />
      <span className="o-vsep" aria-hidden />
      <Seg
        label="Date range"
        value={search.range ?? "last_28_days"}
        onChange={(range) =>
          onSearchChange({ range, through: undefined, page: undefined })
        }
        options={SEARCH_PERFORMANCE_RANGES.map((range) => ({
          value: range,
          label: RANGE_LABELS[range],
        }))}
      />
      <span className="o-vsep" aria-hidden />
      <div className="sp-chips">
        {search.range === "last_7_days" && search.through && (
          <span className="o-chip">
            Through {search.through}
            <button
              type="button"
              className="o-x"
              aria-label="Show latest seven days"
              onClick={() =>
                onSearchChange({ through: undefined, page: undefined })
              }
            >
              <XIcon aria-hidden />
            </button>
          </span>
        )}
        {chips.map((chip) => (
          <span key={chip.id} className="o-chip">
            <button type="button" onClick={openSheet} title="Edit filters">
              <span className="o-k">{chip.name}</span>
              <span className="sp-chip-v">{chip.value}</span>
            </button>
            <button
              type="button"
              className="o-x"
              aria-label={`Remove ${chip.name.toLowerCase()} filter`}
              onClick={() => onSearchChange({ page: undefined, ...chip.clear })}
            >
              <XIcon aria-hidden />
            </button>
          </span>
        ))}
        <Popover
          open={open}
          onOpenChange={(next) => (next ? openSheet() : applyAndClose())}
        >
          <PopoverTrigger
            render={
              <button
                type="button"
                className="o-btn o-btn-quiet"
                data-filter-trigger
              />
            }
          >
            <FunnelSimpleIcon aria-hidden />
            {chips.length > 0 ? "Edit filters" : "Filter"}
            {chips.length === 0 ? <span className="o-kbd">F</span> : null}
          </PopoverTrigger>
          <PopoverContent
            align="start"
            sideOffset={10}
            className="o-filter-pop o-area-search-performance sp-filter-pop gap-0"
          >
            <FilterSheet
              draft={draft}
              onChange={(patch) =>
                setDraft((current) => ({ ...current, ...patch }))
              }
              countries={report?.countries ?? []}
              brandAvailable={brandAvailable}
              onApply={applyAndClose}
              onClearAll={() => setDraft(draftFromSearch({}))}
            />
          </PopoverContent>
        </Popover>
      </div>
      <span className="o-grow" />
      <span className="sp-scope-end">
        {fetching ? <Spinner label="Updating the report" /> : null}
        {report ? (
          <span className="sp-dates">
            {formatPeriod(report.range.startDate, report.range.endDate)}
            <span className="sp-vs">
              {" "}
              vs{" "}
              {formatPeriod(
                report.range.prevStartDate,
                report.range.prevEndDate,
              )}
            </span>
          </span>
        ) : null}
      </span>
    </div>
  );
}
