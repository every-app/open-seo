import { useId } from "react";
import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { Seg } from "@/client/components/optic";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import {
  GSC_BRANDED_CLASSIFICATIONS,
  type GscBrandedClassification,
} from "@/shared/gsc";
import {
  GSC_DEVICES,
  SEARCH_PERFORMANCE_TYPES,
  type SearchPerformanceDevice,
  type SearchPerformanceSearch,
  type SearchPerformanceType,
} from "@/types/schemas/search-performance";
import { countryName } from "./countries";
import { formatCount } from "./SearchPerformanceColumns";

export const TYPE_LABELS: Record<SearchPerformanceType, string> = {
  web: "Web",
  discover: "Discover",
  googleNews: "Google News",
};
export const DEVICE_LABELS: Record<SearchPerformanceDevice, string> = {
  DESKTOP: "Desktop",
  MOBILE: "Mobile",
  TABLET: "Tablet",
};
export const BRAND_LABELS: Record<GscBrandedClassification, string> = {
  BRANDED: "Branded",
  NON_BRANDED: "Non-branded",
};

type Match = "contains" | "equals";

/** What the sheet edits. The report only changes when it is applied. */
export type FilterDraft = {
  type: SearchPerformanceType;
  device: SearchPerformanceDevice | "all";
  country: string;
  brand: GscBrandedClassification | "all";
  pageText: string;
  pageMatch: Match;
  queryText: string;
  queryMatch: Match;
};

export function draftFromSearch(search: SearchPerformanceSearch): FilterDraft {
  return {
    type: search.type ?? "web",
    device: search.device ?? "all",
    country: search.country ?? "",
    brand: search.brand ?? "all",
    pageText: search.pageText ?? "",
    pageMatch: search.pageMatch ?? "contains",
    queryText: search.queryText ?? "",
    queryMatch: search.queryMatch ?? "contains",
  };
}

/**
 * The URL update for a draft. Discover and Google News have no queries (so no
 * query filter or brand split), Google rejects a device filter on Discover,
 * and it can't combine the brand split with a query filter.
 */
export function searchFromDraft(
  draft: FilterDraft,
  previous: SearchPerformanceSearch,
): Partial<SearchPerformanceSearch> {
  const isWeb = draft.type === "web";
  const pageText = draft.pageText.trim();
  const queryText = isWeb ? draft.queryText.trim() : "";
  const typeChanged = draft.type !== (previous.type ?? "web");
  return {
    page: undefined,
    // Another search type has other tabs.
    ...(typeChanged ? { tab: undefined } : {}),
    type: isWeb ? undefined : draft.type,
    device:
      draft.type === "discover" || draft.device === "all"
        ? undefined
        : draft.device,
    country: draft.country || undefined,
    brand:
      isWeb && !queryText && draft.brand !== "all" ? draft.brand : undefined,
    pageText: pageText || undefined,
    pageMatch: pageText && draft.pageMatch === "equals" ? "equals" : undefined,
    queryText: queryText || undefined,
    queryMatch:
      queryText && draft.queryMatch === "equals" ? "equals" : undefined,
  };
}

const MATCH_OPTIONS: { value: Match; label: string }[] = [
  { value: "contains", label: "Contains" },
  { value: "equals", label: "Exactly" },
];

/**
 * Every filter for the report, as a draft. It edits; the page applies it when
 * the sheet closes, so nothing reloads while you set several at once.
 */
export function FilterSheet({
  draft,
  onChange,
  countries,
  brandAvailable,
  onApply,
  onClearAll,
}: {
  draft: FilterDraft;
  onChange: (patch: Partial<FilterDraft>) => void;
  countries: { key: string; clicks: number }[];
  /** False where Google doesn't split this property's queries by brand. */
  brandAvailable: boolean;
  onApply: () => void;
  onClearAll: () => void;
}) {
  const id = useId();
  const isWeb = draft.type === "web";
  const hasQuery = draft.queryText.trim() !== "";
  const countryItems = [
    { value: "", label: "All countries" },
    ...(draft.country && !countries.some((row) => row.key === draft.country)
      ? [{ value: draft.country, label: countryName(draft.country) }]
      : []),
    ...countries.map((row) => ({
      value: row.key,
      label: countryName(row.key),
      clicks: row.clicks,
    })),
  ];
  const hasAny =
    draft.type !== "web" ||
    draft.device !== "all" ||
    draft.country !== "" ||
    draft.brand !== "all" ||
    draft.pageText.trim() !== "" ||
    draft.queryText.trim() !== "";

  return (
    <form
      className="sp-sheet"
      onSubmit={(event) => {
        event.preventDefault();
        onApply();
      }}
    >
      <div className="o-pop-h">
        <b>Filter the report</b>
        <span>Applies when you close</span>
      </div>
      <div className="sp-sheet-body">
        <div className="sp-frow">
          <span className="sp-flabel">Search type</span>
          <Seg
            block
            label="Search type"
            value={draft.type}
            onChange={(type) => onChange({ type })}
            options={SEARCH_PERFORMANCE_TYPES.map((type) => ({
              value: type,
              label: TYPE_LABELS[type],
            }))}
          />
        </div>
        {draft.type === "discover" ? null : (
          <div className="sp-frow">
            <span className="sp-flabel">Device</span>
            <Seg
              block
              label="Device"
              value={draft.device}
              onChange={(device) => onChange({ device })}
              options={[
                { value: "all" as const, label: "All" },
                ...GSC_DEVICES.map((device) => ({
                  value: device,
                  label: DEVICE_LABELS[device],
                })),
              ]}
            />
          </div>
        )}
        <div className="sp-frow">
          <span className="sp-flabel" id={`${id}-country`}>
            Country
          </span>
          <Select
            items={countryItems}
            value={draft.country}
            onValueChange={(next) => onChange({ country: next ?? "" })}
          >
            <SelectTrigger
              className="sp-select"
              aria-labelledby={`${id}-country`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="o-area-search-performance sp-select-pop">
              {countryItems.map((item) => (
                <SelectItem key={item.value || "all"} value={item.value}>
                  <span className="sp-opt">
                    <span>{item.label}</span>
                    {"clicks" in item ? (
                      <span className="sp-opt-n">
                        {formatCount(item.clicks)} clicks
                      </span>
                    ) : null}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {isWeb && (brandAvailable || draft.brand !== "all") ? (
          <div className="sp-frow">
            <span className="sp-flabel">Queries</span>
            <div className="sp-fcontrol">
              <Seg
                block
                label="Branded queries"
                value={hasQuery ? "all" : draft.brand}
                onChange={(brand) => onChange({ brand })}
                options={[
                  { value: "all" as const, label: "All" },
                  ...GSC_BRANDED_CLASSIFICATIONS.map((brand) => ({
                    value: brand,
                    label: BRAND_LABELS[brand],
                    disabled: hasQuery,
                  })),
                ]}
              />
              {hasQuery ? (
                <p className="sp-fhint">
                  Google can't split a query filter by brand, so this is off
                  while the query filter below is set.
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="sp-sheet-sep" />

        <div className="sp-frow">
          <span className="sp-flabel">Page URL</span>
          <div className="sp-text-filter">
            <Seg
              label="Page URL match"
              value={draft.pageMatch}
              onChange={(pageMatch) => onChange({ pageMatch })}
              options={MATCH_OPTIONS}
            />
            <span className="o-field">
              <MagnifyingGlassIcon aria-hidden />
              <input
                value={draft.pageText}
                maxLength={4096}
                placeholder="/blog or a full URL"
                aria-label="Page URL filter"
                onChange={(event) => onChange({ pageText: event.target.value })}
              />
            </span>
          </div>
        </div>
        {isWeb ? (
          <div className="sp-frow">
            <span className="sp-flabel">Query</span>
            <div className="sp-text-filter">
              <Seg
                label="Query match"
                value={draft.queryMatch}
                onChange={(queryMatch) => onChange({ queryMatch })}
                options={MATCH_OPTIONS}
              />
              <span className="o-field">
                <MagnifyingGlassIcon aria-hidden />
                <input
                  value={draft.queryText}
                  maxLength={4096}
                  placeholder="A word or a whole query"
                  aria-label="Query filter"
                  onChange={(event) =>
                    onChange({ queryText: event.target.value })
                  }
                />
              </span>
            </div>
          </div>
        ) : null}
        <p className="sp-fhint sp-fnote">
          Contains ignores case and matches anywhere, including a subfolder.
          Exactly compares the full URL or query, including case.
        </p>
      </div>
      <div className="o-filter-foot">
        <button
          type="button"
          className="o-btn o-btn-quiet o-sm"
          disabled={!hasAny}
          onClick={onClearAll}
        >
          Clear all
        </button>
        <button type="submit" className="o-btn o-btn-primary o-sm">
          Apply filters
        </button>
      </div>
    </form>
  );
}
