import { clampSerpDepth } from "./serp-results";
import {
  getFeatureFlagNumber,
  hasFlagshipBinding,
  NumericFeatureFlag,
} from "@/server/lib/featureFlags";
import { estimateCloroRankCheckCredits } from "@/server/lib/cloro/serp";
import { hasCloroAccess } from "@/server/lib/provider-access";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { isSupportedLocationCode } from "@/shared/keyword-locations";
import { estimateRankCheckCredits } from "@/shared/rank-tracking";
import type { RankTrackingConfig } from "@/types/schemas/rank-tracking";

export type SerpProvider = "dataforseo" | "cloro";

export enum SerpPricing {
  DataForSEO = "dataforseo",
  Cloro = "cloro",
  Both = "both",
}

/**
 * Picks which provider serves an organic SERP lookup or rank check.
 *
 * - Always DataForSEO when `CLORO_API_KEY` is unset, or when `locationCode` is
 *   a legacy numeric sub-country code (Cloro requires an ISO country code).
 * - In hosted production (where Flagship `FLAGS` is bound), routes the
 *   configured percentage (`cloro-serp-traffic-percent`, 0-100, default 0) of
 *   requests to Cloro.
 * - Outside hosted production (self-hosted, previews, local dev), uses Cloro
 *   only when `SERP_PROVIDER=cloro` is explicitly set alongside `CLORO_API_KEY`.
 */
async function cloroTrafficPercent(locationCode?: number) {
  if (locationCode !== undefined && !isSupportedLocationCode(locationCode))
    return 0;
  if (!(await hasCloroAccess())) return 0;
  if (await hasFlagshipBinding()) {
    const rawPercent = await getFeatureFlagNumber(
      NumericFeatureFlag.CloroSerpTrafficPercent,
      0,
    );
    return Math.min(100, Math.max(0, rawPercent));
  }
  const configured = await getOptionalEnvValue("SERP_PROVIDER");
  return configured?.trim().toLowerCase() === "cloro" ? 100 : 0;
}

export async function chooseSerpProvider(options?: {
  locationCode?: number;
}): Promise<SerpProvider> {
  const percent = await cloroTrafficPercent(options?.locationCode);
  if (percent === 0) return "dataforseo";
  if (percent === 100) return "cloro";
  return Math.random() * 100 < percent ? "cloro" : "dataforseo";
}

/** Only a future check with multiple eligible providers needs both prices. */
export async function getSerpPricing(locationCode: number) {
  return pricingForTraffic(await cloroTrafficPercent(locationCode));
}

function pricingForTraffic(percent: number) {
  if (percent === 0) return SerpPricing.DataForSEO;
  if (percent === 100) return SerpPricing.Cloro;
  return SerpPricing.Both;
}

type RankSettings = Pick<
  RankTrackingConfig,
  "locationCode" | "devices" | "serpDepth"
>;

export function quoteRankCheck(
  pricing: SerpPricing | SerpProvider,
  keywords: readonly string[],
  { devices, serpDepth: requestedDepth }: RankSettings,
) {
  const serpDepth = clampSerpDepth(requestedDepth);
  if (pricing === SerpPricing.Cloro)
    return estimateCloroRankCheckCredits(keywords.length, devices, serpDepth);
  const dataforseo = estimateRankCheckCredits(keywords, devices, serpDepth);
  if (pricing === SerpPricing.DataForSEO) return dataforseo;
  const cloro = estimateCloroRankCheckCredits(
    keywords.length,
    devices,
    serpDepth,
  );
  return cloro.costCredits > dataforseo.costCredits ? cloro : dataforseo;
}

/** The next manual check and its preview share one draw. Finishing the
 * check changes lastCheckedAt, so the next check gets a fresh draw. */
export async function resolveRankCheckSerpPlan(
  config: RankSettings & Pick<RankTrackingConfig, "id" | "lastCheckedAt">,
  keywords: readonly string[],
  maxCostCredits?: number,
) {
  const percent = await cloroTrafficPercent(config.locationCode);
  const pricing = pricingForTraffic(percent);
  let serpProvider: SerpPricing.Cloro | SerpPricing.DataForSEO =
    percent === 100 ? SerpPricing.Cloro : SerpPricing.DataForSEO;
  if (percent > 0 && percent < 100) {
    const key = new TextEncoder().encode(
      `${config.id}:${config.lastCheckedAt ?? ""}`,
    );
    const hash = await crypto.subtle.digest("SHA-256", key);
    const draw = new DataView(hash).getUint32(0) / 2 ** 32;
    if (draw * 100 < percent) serpProvider = SerpPricing.Cloro;
  }
  const estimate = quoteRankCheck(serpProvider, keywords, config);
  // A previously approved DataForSEO quote can still fit if the rollout changed.
  if (
    serpProvider === SerpPricing.Cloro &&
    percent < 100 &&
    maxCostCredits != null &&
    estimate.costCredits > maxCostCredits
  ) {
    const other = quoteRankCheck(SerpPricing.DataForSEO, keywords, config);
    if (other.costCredits <= maxCostCredits)
      return {
        serpProvider: SerpPricing.DataForSEO as const,
        pricing,
        ...other,
      };
  }
  return { serpProvider, pricing, ...estimate };
}
