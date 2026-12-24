/** Whether more pages exist, given the raw provider row count for this page
 *  (`response.items.length`). */
export function computeHasMore(
  offset: number,
  fetchedCount: number,
  totalCount: number | null | undefined,
  pageSize: number,
): boolean {
  // A short or empty page means the provider ran out of rows even when its
  // total_count overshoots the actual result set.
  if (fetchedCount < pageSize) return false;
  return totalCount != null ? offset + fetchedCount < totalCount : true;
}
