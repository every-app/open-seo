import type { TerminalSearchCost } from "@/server/billing/searchCharges";
import { MAX_ORGANIC_DEPTH } from "@/shared/rank-tracking";
import { isSupportedLocationCode } from "@/shared/keyword-locations";
import type {
  RankCheckResult,
  SerpLiveItem,
} from "@/server/lib/dataforseo/serp";

/** A terminal receipt includes a cost only when the provider bills at completion. */
type RankCheckCost = TerminalSearchCost | { costUsd?: never };

export type RankCheckTaskOutcome =
  | { status: "pending" }
  | (RankCheckCost & {
      status: "failed";
      message: string;
      upstreamFailure: boolean;
    })
  | (RankCheckCost & { status: "completed"; result: RankCheckResult });

export const CLORO_MAX_DEPTH = 30;

export function supportsCloroSerp(locationCode?: number, depth?: number) {
  return (
    (locationCode === undefined || isSupportedLocationCode(locationCode)) &&
    (depth === undefined || depth <= CLORO_MAX_DEPTH)
  );
}

export function clampSerpDepth(
  depth: number,
  maxDepth = MAX_ORGANIC_DEPTH,
): number {
  return Math.min(maxDepth, Math.max(10, depth));
}

export function buildRankCheckResult(
  input: { keywordId: string; keyword: string; targetDomain: string },
  items: SerpLiveItem[],
): RankCheckResult {
  const target = input.targetDomain.toLowerCase();
  const organicMatch = items.find((item) => {
    if (item.type !== "organic" || item.domain == null) return false;
    const domain = item.domain.toLowerCase();
    return domain === target || domain.endsWith(`.${target}`);
  });

  return {
    keywordId: input.keywordId,
    keyword: input.keyword,
    // rank_group = position among organic results only (what users count as
    // "my ranking"). rank_absolute would also count SERP features (local
    // pack, PAA, AI overviews) and reads as worse than what users see.
    position: organicMatch
      ? (organicMatch.rank_group ?? organicMatch.rank_absolute ?? null)
      : null,
    url: organicMatch?.url ?? null,
    serpFeatures: [...new Set(items.map((item) => item.type).filter(Boolean))],
  };
}
