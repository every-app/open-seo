import { CloroLiveSearch } from "./client";
import { CLORO_USD_PER_CREDIT } from "./pricing";
import { fetchCloroTaskResult, monitorCloro, postCloroTasks } from "./tasks";
import { mapCloroGoogleResultToSerpItems } from "@/server/lib/cloro/serp-mapper";
import type { DataforseoApiResponse } from "@/server/lib/dataforseo/envelope";
import {
  buildRankCheckResult,
  clampSerpDepth,
  type RankCheckTaskOutcome,
} from "@/server/lib/serp-results";
import {
  SERP_ANALYSIS_DEPTH,
  type PostedRankCheckTask,
  type RankCheckPostInput,
  type SerpLiveItem,
  type SerpQuery,
} from "@/server/lib/dataforseo/serp";
import { AppError } from "@/server/lib/errors";
import {
  getIsoCountryCode,
  isSupportedLocationCode,
} from "@/shared/keyword-locations";
import { rankCheckEstimate } from "@/shared/rank-tracking";
import type { RankTrackingConfig } from "@/types/schemas/rank-tracking";

function pagesForDepth(depth: number): number {
  return Math.ceil(clampSerpDepth(depth) / 10);
}

/** Cloro async Google Search cost: 3 base credits + 2 per additional page. */
function cloroGoogleAsyncCredits(depth: number): number {
  return 3 + (pagesForDepth(depth) - 1) * 2;
}

/** Cloro sync Google Search cost: async cost + 2 credit sync surcharge. */
function cloroGoogleSyncCredits(depth: number): number {
  return cloroGoogleAsyncCredits(depth) + 2;
}

export function cloroGoogleAsyncUsd(depth: number): number {
  return cloroGoogleAsyncCredits(depth) * CLORO_USD_PER_CREDIT;
}

export function cloroGoogleSyncUsd(depth: number): number {
  return cloroGoogleSyncCredits(depth) * CLORO_USD_PER_CREDIT;
}

/** Use the Enterprise rate for the asynchronous tasks a rank check posts. */
export function estimateCloroRankCheckCredits(
  keywordCount: number,
  devices: RankTrackingConfig["devices"],
  depth: number,
) {
  return rankCheckEstimate(
    Array<number>(keywordCount).fill(cloroGoogleAsyncUsd(depth)),
    devices,
  );
}

function buildCloroGooglePayload(input: SerpQuery) {
  if (!isSupportedLocationCode(input.locationCode)) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Unsupported location code ${input.locationCode} for Cloro SERP lookup.`,
    );
  }
  const country = getIsoCountryCode(input.locationCode).toUpperCase();
  const pages = pagesForDepth(input.depth ?? SERP_ANALYSIS_DEPTH);
  return {
    query: input.keyword,
    country,
    ...(input.languageCode ? { hl: input.languageCode } : {}),
    ...(input.locationName ? { location: input.locationName } : {}),
    device: input.device ?? "desktop",
    pages,
    // Past page three Cloro needs a Google search mode. Mode 54 can
    // return a successful but empty response on mobile.
    ...(pages > 3 ? { udm: input.device === "mobile" ? 57 : 54 } : {}),
  };
}

// ---------------------------------------------------------------------------
// Sync live Google SERP (interactive SERP reads + websiteResearch)
// ---------------------------------------------------------------------------

export async function fetchCloroLiveSerp(
  input: SerpQuery,
  options?: { timeoutMs?: number; signal?: AbortSignal },
): Promise<DataforseoApiResponse<SerpLiveItem[]>> {
  return monitorCloro(
    "google",
    buildCloroGooglePayload(input),
    mapCloroGoogleResultToSerpItems,
    { ...options, retryFor: CloroLiveSearch.Serp },
  );
}

export async function postCloroRankCheckTasks(
  input: RankCheckPostInput,
): Promise<DataforseoApiResponse<PostedRankCheckTask[]>> {
  const { data, billing } = await postCloroTasks(
    "google",
    input.tasks.map((task) =>
      buildCloroGooglePayload({
        keyword: task.keyword,
        locationCode: input.locationCode,
        languageCode: input.languageCode,
        locationName: input.locationName,
        device: task.device,
        depth: input.depth,
      }),
    ),
    (index, upstream) => {
      if (upstream) input.onUpstreamFailure?.(input.tasks[index]);
    },
  );
  return {
    data: data.map(({ index, taskId }) => ({
      ...input.tasks[index],
      taskId,
      provider: "cloro",
      confirmedChargesOnly: true,
    })),
    billing,
  };
}

/** Collects one queued Cloro rank check task and reports its terminal billed cost. */
export async function fetchCloroRankCheckTaskResult(input: {
  taskId: string;
  keywordId: string;
  keyword: string;
  targetDomain: string;
}): Promise<RankCheckTaskOutcome> {
  const outcome = await fetchCloroTaskResult(input.taskId);
  if (outcome.status !== "completed") return outcome;
  const { result: googleResult, costUsd, legacyQuoteUsd } = outcome;
  try {
    const items = mapCloroGoogleResultToSerpItems(googleResult);
    return {
      status: "completed",
      result: buildRankCheckResult(input, items),
      costUsd,
      legacyQuoteUsd,
    };
  } catch (error) {
    // Terminal COMPLETED task whose payload could not be mapped: report failure
    // along with the billed cost so the hold settles accurately without re-polling.
    return {
      status: "failed",
      upstreamFailure: false,
      message:
        error instanceof Error ? error.message : "Failed to parse Cloro SERP",
      costUsd,
      legacyQuoteUsd,
    };
  }
}
