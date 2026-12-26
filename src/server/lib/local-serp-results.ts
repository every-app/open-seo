export function isSponsoredLocalResult(item: Record<string, unknown>) {
  return item.type === "maps_paid_item" || item.is_paid === true;
}

/** Maps groups ads separately. Without a group rank, absolute positions
 * are only reliable when there are no ads in the results. */
export function unpaidMapsListings(items: Record<string, unknown>[]) {
  const listings = items.filter((item) => !isSponsoredLocalResult(item));
  const hasAds = listings.length !== items.length;
  return listings.map((item, index) => ({
    ...item,
    rank: item.rank_group ?? (hasAds ? null : item.rank_absolute) ?? index + 1,
  }));
}
