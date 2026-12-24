import { fmtCompact, rangeText } from "@/client/components/optic";
import type {
  BacklinksTabFilterValues,
  ReferringDomainsFilterValues,
  TopPagesFilterValues,
} from "../backlinksFilterTypes";

type Preset = { label: string; min: string; max: string };

/** One section of a filter sheet, over the keys of one tab's filter values. */
export type FilterGroup<T> =
  | {
      kind: "terms";
      include: keyof T & string;
      exclude: keyof T & string;
      what: string;
      includePlaceholder: string;
      excludePlaceholder: string;
    }
  | {
      kind: "range";
      min: keyof T & string;
      max: keyof T & string;
      title: string;
      scale: "score" | "count";
      presets: Preset[];
    }
  | { kind: "follow"; linkType: keyof T & string }
  | {
      kind: "links";
      linkType: keyof T & string;
      hideLost: keyof T & string;
      hideBroken: keyof T & string;
    };

const SCORE_STOPS = Array.from({ length: 21 }, (_, index) => index * 5);
const COUNT_STOPS = [0, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 5000, 10000];

export function scaleProps(scale: "score" | "count") {
  return scale === "score"
    ? { stops: SCORE_STOPS, openEnded: false, format: (n: number) => String(n) }
    : {
        stops: COUNT_STOPS,
        openEnded: true,
        format: (n: number) => fmtCompact(n),
      };
}

const AUTHORITY_PRESETS: Preset[] = [
  { label: "20+", min: "20", max: "" },
  { label: "40+", min: "40", max: "" },
  { label: "60+", min: "60", max: "" },
];
const SPAM_PRESETS: Preset[] = [
  { label: "Under 10", min: "", max: "9" },
  { label: "Under 40", min: "", max: "39" },
  { label: "40+", min: "40", max: "" },
];
const COUNT_PRESETS: Preset[] = [
  { label: "2+", min: "2", max: "" },
  { label: "10+", min: "10", max: "" },
  { label: "100+", min: "100", max: "" },
];

export const LINK_GROUPS: FilterGroup<BacklinksTabFilterValues>[] = [
  {
    kind: "terms",
    include: "include",
    exclude: "exclude",
    what: "Linking page URL",
    includePlaceholder: "blog, news",
    excludePlaceholder: "forum, directory",
  },
  {
    kind: "range",
    min: "minDomainRank",
    max: "maxDomainRank",
    title: "Domain authority",
    scale: "score",
    presets: AUTHORITY_PRESETS,
  },
  {
    kind: "range",
    min: "minLinkAuthority",
    max: "maxLinkAuthority",
    title: "Link authority",
    scale: "score",
    presets: AUTHORITY_PRESETS,
  },
  {
    kind: "range",
    min: "minSpamScore",
    max: "maxSpamScore",
    title: "Spam score",
    scale: "score",
    presets: SPAM_PRESETS,
  },
  {
    kind: "links",
    linkType: "linkType",
    hideLost: "hideLost",
    hideBroken: "hideBroken",
  },
];

export const DOMAIN_GROUPS: FilterGroup<ReferringDomainsFilterValues>[] = [
  {
    kind: "terms",
    include: "include",
    exclude: "exclude",
    what: "Domain",
    includePlaceholder: "blog, .edu",
    excludePlaceholder: "forum, directory",
  },
  {
    kind: "range",
    min: "minBacklinks",
    max: "maxBacklinks",
    title: "Backlinks",
    scale: "count",
    presets: COUNT_PRESETS,
  },
  {
    kind: "range",
    min: "minRank",
    max: "maxRank",
    title: "Domain authority",
    scale: "score",
    presets: AUTHORITY_PRESETS,
  },
  {
    kind: "range",
    min: "minSpamScore",
    max: "maxSpamScore",
    title: "Spam score",
    scale: "score",
    presets: SPAM_PRESETS,
  },
];

export const PAGE_GROUPS: FilterGroup<TopPagesFilterValues>[] = [
  {
    kind: "terms",
    include: "include",
    exclude: "exclude",
    what: "Page URL",
    includePlaceholder: "/blog, /docs",
    excludePlaceholder: "/tag, /author",
  },
  {
    kind: "range",
    min: "minBacklinks",
    max: "maxBacklinks",
    title: "Backlinks",
    scale: "count",
    presets: COUNT_PRESETS,
  },
  {
    kind: "range",
    min: "minReferringDomains",
    max: "maxReferringDomains",
    title: "Referring domains",
    scale: "count",
    presets: COUNT_PRESETS,
  },
  {
    kind: "range",
    min: "minRank",
    max: "maxRank",
    title: "Page authority",
    scale: "score",
    presets: AUTHORITY_PRESETS,
  },
];

/** An applied filter as a chip: a muted name, its value, and the keys it clears. */
export type FilterChip<T> = {
  id: string;
  name: string;
  value: string;
  keys: (keyof T & string)[];
};

export function filterChips<T extends Record<string, string>>(
  groups: FilterGroup<T>[],
  values: T,
): FilterChip<T>[] {
  const chips: FilterChip<T>[] = [];
  const set = (key: keyof T & string) => values[key].trim() !== "";
  for (const group of groups) {
    if (group.kind === "terms") {
      if (set(group.include))
        chips.push({
          id: group.include,
          name: "Contains",
          value: values[group.include],
          keys: [group.include],
        });
      if (set(group.exclude))
        chips.push({
          id: group.exclude,
          name: "Excludes",
          value: values[group.exclude],
          keys: [group.exclude],
        });
    } else if (group.kind === "range") {
      if (set(group.min) || set(group.max))
        chips.push({
          id: group.min,
          name: group.title,
          value: rangeText(
            values[group.min],
            values[group.max],
            scaleProps(group.scale).format,
          ),
          keys: [group.min, group.max],
        });
    } else {
      const type = values[group.linkType];
      if (type === "dofollow" || type === "nofollow")
        chips.push({
          id: group.linkType,
          name: "",
          value:
            type === "dofollow" ? "Follow links only" : "Nofollow links only",
          keys: [group.linkType],
        });
      if (group.kind === "follow") continue;
      if (values[group.hideLost] === "true")
        chips.push({
          id: group.hideLost,
          name: "",
          value: "Lost links hidden",
          keys: [group.hideLost],
        });
      if (values[group.hideBroken] === "true")
        chips.push({
          id: group.hideBroken,
          name: "",
          value: "Broken links hidden",
          keys: [group.hideBroken],
        });
    }
  }
  return chips;
}
