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
export async function chooseSerpProvider(options?: {
  locationCode?: number;
}): Promise<SerpProvider> {
  if (
    options?.locationCode !== undefined &&
    !isSupportedLocationCode(options.locationCode)
  ) {
    return "dataforseo";
  }
  if (!(await hasCloroAccess())) {
    return "dataforseo";
  }
  if (await hasFlagshipBinding()) {
    const rawPercent = await getFeatureFlagNumber(
      NumericFeatureFlag.CloroSerpTrafficPercent,
      0,
    );
    const percent = Math.min(100, Math.max(0, rawPercent));
    if (percent <= 0) return "dataforseo";
    if (percent >= 100) return "cloro";
    return Math.random() * 100 < percent ? "cloro" : "dataforseo";
  }
  const configured = await getOptionalEnvValue("SERP_PROVIDER");
  return configured?.trim().toLowerCase() === "cloro" ? "cloro" : "dataforseo";
}

/**
 * Resolves the SERP provider and worst-case credit estimate for a rank check.
 * If the caller approved a DataForSEO-based `maxCostCredits` that Cloro's
 * deeper-page pricing would exceed, falls back to DataForSEO so the rollout
 * never rejects or overcharges an approved check.
 */
export async function resolveRankCheckSerpPlan(input: {
  keywords: readonly string[];
  locationCode: number;
  devices: RankTrackingConfig["devices"];
  serpDepth: number;
  maxCostCredits?: number;
}): Promise<{ serpProvider: SerpProvider; costCredits: number }> {
  const dataforseoEstimate = estimateRankCheckCredits(
    input.keywords,
    input.devices,
    input.serpDepth,
  );
  const candidate = await chooseSerpProvider({
    locationCode: input.locationCode,
  });
  if (candidate !== "cloro") {
    return {
      serpProvider: "dataforseo",
      costCredits: dataforseoEstimate.costCredits,
    };
  }
  const cloroEstimate = estimateCloroRankCheckCredits(
    input.keywords.length,
    input.devices,
    input.serpDepth,
  );
  if (
    input.maxCostCredits != null &&
    cloroEstimate.costCredits > input.maxCostCredits &&
    dataforseoEstimate.costCredits <= input.maxCostCredits
  ) {
    return {
      serpProvider: "dataforseo",
      costCredits: dataforseoEstimate.costCredits,
    };
  }
  return { serpProvider: "cloro", costCredits: cloroEstimate.costCredits };
}
