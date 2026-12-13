import { paidSearchOptions } from "@/client/lib/paidSearchOptions";
import { useQuery } from "@tanstack/react-query";
import { keepSameTarget } from "./keepSameTarget";
import { maxCpcInUsd, minCpcInUsd, type Money } from "@/client/lib/money";
import { useMoney } from "@/client/lib/useMoney";
import { getDomainKeywordsPage } from "@/serverFunctions/domain";
import type { ResearchScope } from "@/shared/researchScope";
import type {
  DomainFilterValues,
  DomainSortMode,
  SortOrder,
} from "@/client/features/domain/types";

type DomainKeywordsQueryInput = {
  projectId: string;
  domain: string;
  scope: ResearchScope;
  locationCode: number | undefined;
  page: number;
  pageSize: number;
  sortMode: DomainSortMode;
  sortOrder: SortOrder;
  appliedFilters: DomainFilterValues;
  enabled: boolean;
};

function toNumberOrUndefined(value: string): number | undefined {
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** The filters as the server takes them: CPC bounds entered in the user's
 *  currency go in US dollars, the currency DataForSEO compares CPC in. */
function toFiltersPayload(
  filters: DomainFilterValues,
  money: Money,
): Record<string, unknown> {
  const cpcInUsd = (value: string, toUsd: typeof minCpcInUsd) => {
    const amount = toNumberOrUndefined(value);
    return amount == null ? undefined : toUsd(amount, money);
  };
  return {
    include: filters.include || undefined,
    exclude: filters.exclude || undefined,
    minTraffic: toNumberOrUndefined(filters.minTraffic),
    maxTraffic: toNumberOrUndefined(filters.maxTraffic),
    minVol: toNumberOrUndefined(filters.minVol),
    maxVol: toNumberOrUndefined(filters.maxVol),
    minCpc: cpcInUsd(filters.minCpc, minCpcInUsd),
    maxCpc: cpcInUsd(filters.maxCpc, maxCpcInUsd),
    minKd: toNumberOrUndefined(filters.minKd),
    maxKd: toNumberOrUndefined(filters.maxKd),
    minRank: toNumberOrUndefined(filters.minRank),
    maxRank: toNumberOrUndefined(filters.maxRank),
  };
}

export function useDomainKeywordsQuery(input: DomainKeywordsQueryInput) {
  const money = useMoney();
  const filtersPayload = toFiltersPayload(input.appliedFilters, money);
  const queryKey = [
    "domain-keywords",
    input.projectId,
    input.domain,
    input.scope,
    input.locationCode,
    input.page,
    input.pageSize,
    input.sortMode,
    input.sortOrder,
    filtersPayload,
  ];
  return useQuery({
    ...paidSearchOptions(input.enabled && Boolean(input.domain)),
    queryKey,
    queryFn: () =>
      getDomainKeywordsPage({
        data: {
          projectId: input.projectId,
          domain: input.domain,
          scope: input.scope,
          locationCode: input.locationCode,
          page: input.page,
          pageSize: input.pageSize,
          sortMode: input.sortMode,
          sortOrder: input.sortOrder,
          filters: filtersPayload,
        },
      }),
    staleTime: 60_000,
    // A new page, sort or filter keeps the rows on screen until it arrives.
    placeholderData: keepSameTarget(queryKey),
  });
}
