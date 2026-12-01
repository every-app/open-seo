import type {
  KeywordsFilterValues,
  PagesFilterValues,
} from "@/client/features/domain/types";
import type { RangeFilterDef, TextFilter } from "./DomainFilters";

/* The filters each table offers, in sheet order. */

const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

// Top keywords
export const KEYWORD_TEXT_FILTERS: TextFilter<KeywordsFilterValues>[] = [
  {
    key: "include",
    chip: "Includes",
    label: "Include terms",
    placeholder: "audit, checker, template",
  },
  {
    key: "exclude",
    chip: "Excludes",
    label: "Exclude terms",
    placeholder: "jobs, salary, course",
    exclude: true,
  },
];

// Traffic, then Volume: the order the filter tests count Min and Max fields in.
export const KEYWORD_RANGE_FILTERS: RangeFilterDef<KeywordsFilterValues>[] = [
  {
    title: "Traffic",
    chip: "Traffic",
    min: "minTraffic",
    max: "maxTraffic",
    format: (n) => compact.format(n),
    presets: [
      { label: "10+", min: "10", max: "" },
      { label: "100+", min: "100", max: "" },
      { label: "1K+", min: "1000", max: "" },
    ],
  },
  {
    title: "Search volume",
    chip: "Volume",
    min: "minVol",
    max: "maxVol",
    format: (n) => compact.format(n),
    presets: [
      { label: "Under 1K", min: "", max: "999" },
      { label: "100+", min: "100", max: "" },
      { label: "1K+", min: "1000", max: "" },
      { label: "10K+", min: "10000", max: "" },
    ],
  },
  {
    title: "Rank",
    chip: "Rank",
    min: "minRank",
    max: "maxRank",
    format: (n) => String(n),
    presets: [
      { label: "Top 3", min: "1", max: "3" },
      { label: "Top 10", min: "1", max: "10" },
      { label: "11–20", min: "11", max: "20" },
      { label: "21+", min: "21", max: "" },
    ],
  },
  {
    title: "Keyword difficulty",
    chip: "Difficulty",
    min: "minKd",
    max: "maxKd",
    format: (n) => String(n),
    presets: [
      { label: "Easy", min: "", max: "29" },
      { label: "Medium", min: "30", max: "49" },
      { label: "Hard", min: "50", max: "69" },
      { label: "Very hard", min: "70", max: "" },
    ],
  },
  {
    title: "Cost per click",
    chip: "CPC",
    min: "minCpc",
    max: "maxCpc",
    unit: "$",
    format: (n) => `$${n}`,
    presets: [
      { label: "Under $1", min: "", max: "0.99" },
      { label: "$1–$5", min: "1", max: "5" },
      { label: "$5+", min: "5", max: "" },
    ],
  },
];

// Top pages
export const PAGE_TEXT_FILTERS: TextFilter<PagesFilterValues>[] = [
  {
    key: "include",
    chip: "Includes",
    label: "Include page terms",
    placeholder: "pricing, tools, guides",
  },
  {
    key: "exclude",
    chip: "Excludes",
    label: "Exclude page terms",
    placeholder: "blog, tag, archive",
    exclude: true,
  },
];

// Traffic, then Keywords: the order the filter tests count Min and Max in.
export const PAGE_RANGE_FILTERS: RangeFilterDef<PagesFilterValues>[] = [
  {
    title: "Traffic",
    chip: "Traffic",
    min: "minTraffic",
    max: "maxTraffic",
    format: (n) => compact.format(n),
    presets: [
      { label: "10+", min: "10", max: "" },
      { label: "100+", min: "100", max: "" },
      { label: "1K+", min: "1000", max: "" },
    ],
  },
  {
    title: "Keywords",
    chip: "Keywords",
    min: "minVol",
    max: "maxVol",
    format: (n) => compact.format(n),
    presets: [
      { label: "5+", min: "5", max: "" },
      { label: "20+", min: "20", max: "" },
      { label: "100+", min: "100", max: "" },
    ],
  },
];
