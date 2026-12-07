import { fmtCompact, rangeText } from "@/client/components/optic";
import {
  formatAmount,
  maxCpcInUsd,
  minCpcInUsd,
  type Money,
} from "@/client/lib/money";
import type { SavedKeywordRow } from "@/types/keywords";

export type SavedKeywordsFilterValues = {
  include: string;
  exclude: string;
  minVol: string;
  maxVol: string;
  minCpc: string;
  maxCpc: string;
  minKd: string;
  maxKd: string;
};

export const EMPTY_SAVED_KEYWORDS_FILTERS: SavedKeywordsFilterValues = {
  include: "",
  exclude: "",
  minVol: "",
  maxVol: "",
  minCpc: "",
  maxCpc: "",
  minKd: "",
  maxKd: "",
};

type AppliedSavedKeywordsFilters = {
  includeTerms?: string[];
  excludeTerms?: string[];
  minVolume?: number | null;
  maxVolume?: number | null;
  minCpc?: number | null;
  maxCpc?: number | null;
  minDifficulty?: number | null;
  maxDifficulty?: number | null;
};

function parseTerms(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[,+]/)
    .map((term) => term.trim())
    .filter(Boolean);
}

function clamp(value: number, bounds: { min?: number; max?: number }) {
  if (bounds.min != null && value < bounds.min) return bounds.min;
  if (bounds.max != null && value > bounds.max) return bounds.max;
  return value;
}

function toIntOrUndef(
  value: string,
  bounds: { min?: number; max?: number } = {},
): number | undefined {
  if (!value.trim()) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) return undefined;
  return Math.trunc(clamp(n, bounds));
}

function toFloatOrUndef(
  value: string,
  bounds: { min?: number; max?: number } = {},
): number | undefined {
  if (!value.trim()) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) return undefined;
  return clamp(n, bounds);
}

/** The filters as the server applies them. CPC bounds are entered in the
 *  user's currency and compiled to US dollars, the currency CPC is stored in. */
export function compileSavedKeywordsFilters(
  values: SavedKeywordsFilterValues,
  money: Money,
): AppliedSavedKeywordsFilters {
  const includeTerms = parseTerms(values.include);
  const excludeTerms = parseTerms(values.exclude);
  const cpcInUsd = (value: string, toUsd: typeof minCpcInUsd) => {
    const amount = toFloatOrUndef(value, { min: 0 });
    return amount == null ? undefined : toUsd(amount, money);
  };
  return {
    includeTerms: includeTerms.length > 0 ? includeTerms : undefined,
    excludeTerms: excludeTerms.length > 0 ? excludeTerms : undefined,
    minVolume: toIntOrUndef(values.minVol, { min: 0 }),
    maxVolume: toIntOrUndef(values.maxVol, { min: 0 }),
    minCpc: cpcInUsd(values.minCpc, minCpcInUsd),
    maxCpc: cpcInUsd(values.maxCpc, maxCpcInUsd),
    minDifficulty: toIntOrUndef(values.minKd, { min: 0, max: 100 }),
    maxDifficulty: toIntOrUndef(values.maxKd, { min: 0, max: 100 }),
  };
}

const GROUP_ORDER = ["include", "exclude", "volume", "kd", "cpc"] as const;
type FilterGroup = (typeof GROUP_ORDER)[number];

const FILTER_GROUPS: Record<FilterGroup, (keyof SavedKeywordsFilterValues)[]> =
  {
    include: ["include"],
    exclude: ["exclude"],
    volume: ["minVol", "maxVol"],
    kd: ["minKd", "maxKd"],
    cpc: ["minCpc", "maxCpc"],
  };

export function activeGroups(values: SavedKeywordsFilterValues): FilterGroup[] {
  return GROUP_ORDER.filter((group) =>
    FILTER_GROUPS[group].some((key) => values[key].trim() !== ""),
  );
}

export function withoutGroup(
  values: SavedKeywordsFilterValues,
  group: FilterGroup,
): SavedKeywordsFilterValues {
  const next = { ...values };
  for (const key of FILTER_GROUPS[group]) next[key] = "";
  return next;
}

/** A filter as a chip reads: ["Volume", "100–1K"]. */
export function groupSummary(
  group: FilterGroup,
  values: SavedKeywordsFilterValues,
  money: Money,
): [string, string] {
  switch (group) {
    case "include":
      return ["Includes", parseTerms(values.include).join(", ")];
    case "exclude":
      return ["Excludes", parseTerms(values.exclude).join(", ")];
    case "volume":
      return ["Volume", rangeText(values.minVol, values.maxVol, fmtCompact)];
    case "kd":
      return ["Difficulty", rangeText(values.minKd, values.maxKd, String)];
    case "cpc":
      return [
        "CPC",
        rangeText(values.minCpc, values.maxCpc, (n) => formatAmount(n, money)),
      ];
  }
}

function inRange(
  value: number | null,
  min: number | null | undefined,
  max: number | null | undefined,
) {
  if (min == null && max == null) return true;
  // The server compares in SQL, where a missing metric never matches a bound.
  if (value == null) return false;
  return (min == null || value >= min) && (max == null || value <= max);
}

/**
 * The server's filter, run on rows already loaded, so the filter sheet can
 * count what a draft would show before it is applied. Tags match any of
 * `tagIds`, as on the server.
 */
export function matchesSavedKeywordFilters(
  row: SavedKeywordRow,
  filters: AppliedSavedKeywordsFilters,
  tagIds: string[],
): boolean {
  const keyword = row.keyword.toLowerCase();
  if (filters.includeTerms?.some((term) => !keyword.includes(term)))
    return false;
  if (filters.excludeTerms?.some((term) => keyword.includes(term)))
    return false;
  if (tagIds.length > 0 && !row.tags.some((tag) => tagIds.includes(tag.id)))
    return false;
  return (
    inRange(row.searchVolume, filters.minVolume, filters.maxVolume) &&
    inRange(row.cpc, filters.minCpc, filters.maxCpc) &&
    inRange(row.keywordDifficulty, filters.minDifficulty, filters.maxDifficulty)
  );
}
