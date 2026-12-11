import { useSuspenseQuery } from "@tanstack/react-query";
import { currencyQueryOptions } from "@/client/features/settings/currencyQueries";
import type { Money } from "@/client/lib/money";

/** The user's currency from their settings. Routes that show CPC load it
 *  first, so this never suspends. */
export function useMoney(): Money {
  return useSuspenseQuery(currencyQueryOptions()).data;
}
