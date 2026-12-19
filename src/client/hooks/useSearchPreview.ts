import {
  skipToken,
  useQuery,
  useQueryClient,
  type QueryKey,
} from "@tanstack/react-query";

/** Keep in-flight previews independent across open searches. A late answer
 * for another tab must neither replace this one nor mark its paid query done. */
export function useSearchPreview<T>(key: QueryKey) {
  const client = useQueryClient();
  const queryKey = ["search-preview", ...key];
  const { data } = useQuery<T | null>({
    queryKey,
    queryFn: skipToken,
    gcTime: 5 * 60_000,
  });
  function show(value: T | null) {
    client.setQueryData<T | null>(queryKey, value);
  }
  return [data, show] as const;
}
