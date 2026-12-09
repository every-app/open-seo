import type { KeywordFilterValues } from "@/client/features/keywords/keywordResearchTypes";

export type FilterKey = keyof KeywordFilterValues;
export type FilterGroup =
  | "include"
  | "exclude"
  | "volume"
  | "kd"
  | "cpc"
  | "intent";

export const FILTER_KEYS: FilterKey[] = [
  "include",
  "exclude",
  "minVol",
  "maxVol",
  "minKd",
  "maxKd",
  "minCpc",
  "maxCpc",
  "intents",
];
const GROUP_ORDER: FilterGroup[] = [
  "include",
  "exclude",
  "volume",
  "kd",
  "cpc",
  "intent",
];

export const FILTER_GROUPS: Record<FilterGroup, FilterKey[]> = {
  include: ["include"],
  exclude: ["exclude"],
  volume: ["minVol", "maxVol"],
  kd: ["minKd", "maxKd"],
  cpc: ["minCpc", "maxCpc"],
  intent: ["intents"],
};

export function activeGroups(values: KeywordFilterValues): FilterGroup[] {
  return GROUP_ORDER.filter((group) =>
    FILTER_GROUPS[group].some((key) => values[key].trim() !== ""),
  );
}
