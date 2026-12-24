import {
  EMPTY_BACKLINKS_FILTERS,
  EMPTY_REFERRING_DOMAINS_FILTERS,
  EMPTY_TOP_PAGES_FILTERS,
} from "../backlinksFilterTypes";
import {
  DOMAIN_GROUPS,
  LINK_GROUPS,
  PAGE_GROUPS,
  type FilterGroup,
} from "../optic/filterGroups";
import type { BacklinksTab } from "@/types/schemas/backlinks";
import type {
  MozLinkRow,
  MozLinkingDomainRow,
  MozTopPageRow,
} from "@/server/features/backlinks/services/mozBacklinksSchema";

export const EMPTY_MOZ_FILTERS = {
  backlinks: EMPTY_BACKLINKS_FILTERS,
  domains: EMPTY_REFERRING_DOMAINS_FILTERS,
  pages: EMPTY_TOP_PAGES_FILTERS,
};

// Moz exposes page authority, and counts linking pages instead of individual backlinks.
export const MOZ_GROUPS: Record<
  BacklinksTab,
  FilterGroup<Record<string, string>>[]
> = {
  backlinks: LINK_GROUPS.map((group) => {
    if (group.kind === "links")
      return { kind: "follow", linkType: group.linkType };
    if (group.kind === "range" && group.min === "minLinkAuthority")
      return { ...group, title: "Page authority" };
    return group;
  }),
  domains: DOMAIN_GROUPS.map((group) =>
    group.kind === "range" && group.min === "minBacklinks"
      ? { ...group, title: "Linking pages" }
      : group,
  ),
  pages: PAGE_GROUPS.map((group) =>
    group.kind === "range" && group.min === "minBacklinks"
      ? { ...group, title: "Linking pages" }
      : group,
  ),
};

function inRange(value: number | null, min: string, max: string) {
  if (!min && !max) return true;
  return (
    value !== null &&
    (!min || value >= Number(min)) &&
    (!max || value <= Number(max))
  );
}

function terms(text: string) {
  return text
    .toLowerCase()
    .split(/[,+]/)
    .map((term) => term.trim())
    .filter(Boolean);
}

function matchTerms({
  include,
  exclude,
}: {
  include: string;
  exclude: string;
}) {
  const wanted = terms(include);
  const blocked = terms(exclude);
  return (value: string) => {
    const text = value.toLowerCase();
    return (
      (!wanted.length || wanted.some((term) => text.includes(term))) &&
      !blocked.some((term) => text.includes(term))
    );
  };
}

export function filterMozLinks(
  rows: MozLinkRow[],
  f: typeof EMPTY_BACKLINKS_FILTERS,
) {
  const matches = matchTerms(f);
  return rows.filter(
    (row) =>
      matches(row.sourceUrl) &&
      inRange(row.sourceDomainAuthority, f.minDomainRank, f.maxDomainRank) &&
      inRange(
        row.sourcePageAuthority,
        f.minLinkAuthority,
        f.maxLinkAuthority,
      ) &&
      inRange(row.sourceSpamScore, f.minSpamScore, f.maxSpamScore) &&
      (!f.linkType || row.nofollow === (f.linkType === "nofollow")),
  );
}

export function filterMozDomains(
  rows: MozLinkingDomainRow[],
  f: typeof EMPTY_REFERRING_DOMAINS_FILTERS,
) {
  const matches = matchTerms(f);
  return rows.filter(
    (row) =>
      matches(row.domain) &&
      inRange(row.linkingPages, f.minBacklinks, f.maxBacklinks) &&
      inRange(row.domainAuthority, f.minRank, f.maxRank) &&
      inRange(row.spamScore, f.minSpamScore, f.maxSpamScore),
  );
}

export function filterMozPages(
  rows: MozTopPageRow[],
  f: typeof EMPTY_TOP_PAGES_FILTERS,
) {
  const matches = matchTerms(f);
  return rows.filter(
    (row) =>
      matches(row.page) &&
      inRange(row.externalLinks, f.minBacklinks, f.maxBacklinks) &&
      inRange(
        row.linkingDomains,
        f.minReferringDomains,
        f.maxReferringDomains,
      ) &&
      inRange(row.pageAuthority, f.minRank, f.maxRank),
  );
}
