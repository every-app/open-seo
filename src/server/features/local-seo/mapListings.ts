import { z } from "zod";

// Maps gives ads their own type. Local Finder can mark a regular listing as paid.
export function isSponsoredLocalListing(item: Record<string, unknown>) {
  return item.type === "maps_paid_item" || item.is_paid === true;
}

// Missing or malformed rank metadata shouldn't discard a whole grid.
const rankNumber = z.number().int().positive();

/** A shop can also advertise under the same name. Filter ads before matching.
 * Maps' group rank already excludes ads. When only absolute ranks are available,
 * subtract the ads above each result and preserve gaps in sparse responses. */
export function unpaidMapListings(items: Record<string, unknown>[]) {
  const listings: { item: Record<string, unknown>; rank: number }[] = [];
  let ads = 0;
  for (const item of items) {
    if (isSponsoredLocalListing(item)) {
      ads++;
      continue;
    }
    const group = rankNumber.safeParse(item.rank_group).data;
    const absolute = rankNumber.safeParse(item.rank_absolute).data;
    const rank =
      group ??
      (absolute && absolute > ads ? absolute - ads : listings.length + 1);
    listings.push({ item, rank });
  }
  return listings;
}
