import type { MozLinkRow } from "@/server/features/backlinks/services/mozBacklinksSchema";
import { hostOf } from "../optic/cells";

export function sourceHost(row: MozLinkRow) {
  return hostOf(row.sourceUrl) || row.sourceDomain;
}

export type MozLinkListRow = MozLinkRow & { otherLinks?: MozLinkRow[] };

/** Group only the loaded matches. Keep each host's first link in the current sort. */
export function onePerSite(rows: MozLinkRow[]): MozLinkListRow[] {
  const sites = new Map<string, MozLinkRow[]>();
  for (const row of rows) {
    const host = sourceHost(row);
    const links = sites.get(host);
    if (links) links.push(row);
    else sites.set(host, [row]);
  }
  return [...sites.values()].map(([first, ...otherLinks]) => ({
    ...first,
    otherLinks,
  }));
}
