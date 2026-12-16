import type { QueryStatus } from "@tanstack/react-query";

// A lost response can already have been billed. retryOnMount alone doesn't
// cover changing keys on the same screen. Keep a failure until the user
// explicitly calls refetch, including when they switch away and back.
export function paidSearchOptions(ready: boolean) {
  return {
    enabled: ({ state }: { state: { status: QueryStatus } }) =>
      ready && state.status !== "error",
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  } as const;
}
