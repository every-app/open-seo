import { z } from "zod";
import { useLocalHistoryStore } from "@/client/hooks/useLocalHistoryStore";
import { jsonCodec } from "@/shared/json";
import { keywordsSearchSchema } from "@/types/schemas/keywords";

const MAX_HISTORY = 20;

const searchHistoryItemSchema = z.object({
  keyword: z.string(),
  locationCode: z.number(),
  locationName: z.string(),
  localLocationName: z.string().optional(),
  kLimit: keywordsSearchSchema.shape.kLimit,
  mode: keywordsSearchSchema.shape.mode,
  cs: z.boolean().optional(),
  grp: z.boolean().optional(),
  timestamp: z.number(),
});

type SearchHistoryItem = z.infer<typeof searchHistoryItemSchema>;
export type SearchHistoryInput = Omit<SearchHistoryItem, "timestamp">;

const searchHistorySchema = z.array(searchHistoryItemSchema);
const searchHistoryCodec = jsonCodec(searchHistorySchema);

export function useSearchHistory(projectId: string) {
  const { history, isLoaded, addItem, removeItem, clearItems } =
    useLocalHistoryStore<SearchHistoryItem, SearchHistoryInput>({
      storageKey: `search-history:${projectId}`,
      maxItems: MAX_HISTORY,
      parse: (raw) => {
        const parsed = searchHistoryCodec.safeParse(raw);
        return parsed.success ? parsed.data : null;
      },
      isSameItem: (existing, next) =>
        existing.keyword === next.keyword &&
        existing.locationCode === next.locationCode &&
        existing.localLocationName === next.localLocationName,
      createItem: (item) => ({
        ...item,
        timestamp: Date.now(),
      }),
      getItemKey: (item) => item.timestamp,
    });

  return {
    history,
    isLoaded,
    addSearch: addItem,
    clearHistory: clearItems,
    removeHistoryItem: removeItem,
  };
}
