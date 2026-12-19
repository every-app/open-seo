import { useId } from "react";
import { InfoIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { Seg } from "@/client/components/optic";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/client/components/ui/tooltip";
import {
  GSC_BRANDED_CLASSIFICATIONS,
  type GscBrandedClassification,
} from "@/shared/gsc";
import {
  effectiveSearchScope,
  GSC_DEVICES,
  SEARCH_PERFORMANCE_SCOPES,
  SEARCH_PERFORMANCE_TYPES,
  searchSupportsDevice,
  searchSupportsQueries,
  searchTypeSupportsGenerativeAi,
  type SearchPerformanceDevice,
  type SearchPerformanceScope,
  type SearchPerformanceSearch,
  type SearchPerformanceType,
} from "@/types/schemas/search-performance";
import { countryName } from "./countries";
import { formatCount } from "./SearchPerformanceColumns";

export const TYPE_LABELS: Record<SearchPerformanceType, string> = {
  web: "Web",
  webMultimodal: "Multimodal",
  discover: "Discover",
  googleNews: "Google News",
};
export const SCOPE_LABELS: Record<SearchPerformanceScope, string> = {
  overall: "All search",
  generativeAi: "AI search",
};
const AI_SEARCH_TOOLTIP =
  "Results from Google AI Overviews & AI Mode, without a query or position";

export function AiSearchLabel() {
  return (
    <span className="sp-ai-label">
      <span>{SCOPE_LABELS.generativeAi}</span>
      <Tooltip>
        <TooltipTrigger
          delay={150}
          render={
            <span
              className="sp-ai-info"
              onClick={(event) => event.stopPropagation()}
            />
          }
        >
          <InfoIcon aria-hidden />
        </TooltipTrigger>
        <TooltipContent align="start" alignOffset={-10}>
          {AI_SEARCH_TOOLTIP}
        </TooltipContent>
      </Tooltip>
    </span>
  );
}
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
  scope: SearchPerformanceScope;
  device: SearchPerformanceDevice | "all";
  country: string;
  brand: GscBrandedClassification | "all";
  pageText: string;
  pageMatch: Match;
  queryText: string;
  queryMatch: Match;
};

export function draftFromSearch(search: SearchPerformanceSearch): FilterDraft {
  const type = search.type ?? "web";
  return {
    type,
    scope: effectiveSearchScope(type, search.scope),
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
 * The URL update for a draft. Only overall Web search has queries (and brand
 * splits), Google rejects a device filter on Discover, Google News has no
 * generative AI scope, and Google can't combine the brand split with a query
 * filter.
 */
export function searchFromDraft(
  draft: FilterDraft,
  previous: SearchPerformanceSearch,
): Partial<SearchPerformanceSearch> {
  const scope = effectiveSearchScope(draft.type, draft.scope);
  const hasQueries = searchSupportsQueries(draft.type, scope);
  const pageText = draft.pageText.trim();
  const queryText = hasQueries ? draft.queryText.trim() : "";
  const prevType = previous.type ?? "web";
  const prevScope = effectiveSearchScope(prevType, previous.scope);
  const viewChanged = draft.type !== prevType || scope !== prevScope;
  return {
    page: undefined,
    // Changing type or scope can change which tabs exist.
    ...(viewChanged ? { tab: undefined } : {}),
    type: draft.type === "web" ? undefined : draft.type,
    scope: scope === "overall" ? undefined : scope,
    device:
      !searchSupportsDevice(draft.type) || draft.device === "all"
        ? undefined
        : draft.device,
    country: draft.country || undefined,
    brand:
      hasQueries && !queryText && draft.brand !== "all"
        ? draft.brand
        : undefined,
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
  const supportsAi = searchTypeSupportsGenerativeAi(draft.type);
  const scope = effectiveSearchScope(draft.type, draft.scope);
  const hasQueries = searchSupportsQueries(draft.type, scope);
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
    scope !== "overall" ||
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
        <div className="sp-frow">
          <span className="sp-flabel">Scope</span>
          <div className="sp-fcontrol">
            <Seg
              block
              label="Scope"
              value={scope}
              onChange={(nextScope) => onChange({ scope: nextScope })}
              options={SEARCH_PERFORMANCE_SCOPES.map((option) => ({
                value: option,
                label:
                  option === "generativeAi" ? (
                    <AiSearchLabel />
                  ) : (
                    SCOPE_LABELS[option]
                  ),
                disabled: option === "generativeAi" && !supportsAi,
              }))}
            />
            {!supportsAi ? (
              <p className="sp-fhint">
                Google doesn&rsquo;t report AI search data for Google News.
              </p>
            ) : null}
          </div>
        </div>
        {searchSupportsDevice(draft.type) ? (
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
        ) : null}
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
        {hasQueries && (brandAvailable || draft.brand !== "all") ? (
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
        {hasQueries ? (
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
          Contains ignores case and matches anywhere, including a subfolder.{" "}
          {hasQueries
            ? "Exactly compares the full URL or query, including case."
            : "Exactly compares the full URL, including case."}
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
