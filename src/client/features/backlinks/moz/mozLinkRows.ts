import type { MozLinkRow } from "@/server/features/backlinks/services/mozBacklinksSchema";
import { hostOf } from "../optic/cells";

export function sourceHost(row: MozLinkRow) {
  return hostOf(row.sourceUrl) || row.sourceDomain;
}

/** A Moz link, and in the one-per-site view how many loaded links its site has. */
export type MozLinkListRow = MozLinkRow & { siteLinks?: number };

/**
 * Moz's link list has no per-site limit (its `scope` option returns the same
 * rows for page, subdomain and domain), so the one-per-site view keeps each
 * linking host's first loaded link, the strongest in the current sort, and
 * counts the rest.
 */
export function onePerSite(rows: MozLinkRow[]): MozLinkListRow[] {
  const sites = new Map<string, { row: MozLinkRow; siteLinks: number }>();
  for (const row of rows) {
    const site = sites.get(sourceHost(row));
    if (site) site.siteLinks += 1;
    else sites.set(sourceHost(row), { row, siteLinks: 1 });
  }
  return [...sites.values()].map(({ row, siteLinks }) => ({
    ...row,
    siteLinks,
  }));
}
