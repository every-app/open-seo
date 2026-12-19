import { queryOptions } from "@tanstack/react-query";
import { getSavedKeywords } from "@/serverFunctions/keywords";
import type { SavedKeywordsSearch } from "@/types/schemas/keywords";
import { toSavedKeywordSort } from "./savedKeywordsUtils";

export function savedFirstPageOptions(
  projectId: string,
  search: SavedKeywordsSearch,
) {
  const input = {
    projectId,
    page: 1,
    pageSize: search.size ?? 50,
    sort: toSavedKeywordSort(search.sort ?? "fetchedAt"),
    order: search.order ?? "desc",
  };
  return queryOptions({
    queryKey: ["savedKeywords", projectId, input],
    queryFn: () => getSavedKeywords({ data: input }),
  });
}
