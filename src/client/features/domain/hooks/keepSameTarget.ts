import type { QueryKey } from "@tanstack/react-query";

/**
 * `placeholderData` for a domain table: while another page, sort or filter of
 * the same lookup loads, the rows stay on screen. Keys start with
 * [name, projectId, domain, scope, locationCode]; a different lookup starts
 * empty, so a table never shows another site's or market's rows.
 */
export function keepSameTarget<T>(queryKey: QueryKey) {
  return (
    previous: T | undefined,
    previousQuery: { queryKey: QueryKey } | undefined,
  ): T | undefined => {
    const previousKey = previousQuery?.queryKey;
    if (!previousKey) return undefined;
    const sameTarget = [0, 1, 2, 3, 4].every(
      (index) => previousKey[index] === queryKey[index],
    );
    return sameTarget ? previous : undefined;
  };
}
