import { CLORO_USD_PER_CREDIT } from "./pricing";
import { fetchCloroTaskResult, monitorCloro, postCloroTasks } from "./tasks";
import { mapCloroGoogleResultToSerpItems } from "@/server/lib/cloro/serp-mapper";
import type { DataforseoApiResponse } from "@/server/lib/dataforseo/envelope";
import {
  buildRankCheckResult,
  clampSerpDepth,
} from "@/server/lib/serp-results";
import {
  SERP_ANALYSIS_DEPTH,
  type PostedRankCheckTask,
  type RankCheckResult,
  type RankCheckTaskInput,
  type SerpLiveItem,
  type SerpQuery,
} from "@/server/lib/dataforseo/serp";
import { AppError } from "@/server/lib/errors";
import {
  applyBillingMarkupUsd,
  creditsForProviderUsd,
  roundUsdForBilling,
} from "@/shared/billing";
import {
  getIsoCountryCode,
  isSupportedLocationCode,
} from "@/shared/keyword-locations";
import {
  devicesCount,
  MAX_READS_PER_CHECK,
  MAX_TASKS_PER_POST,
} from "@/shared/rank-tracking";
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

/**
 * Worst-case rank check credits when routed to Cloro: mirrors
 * estimateRankCheckCredits' per-batch rounding and MAX_READS_PER_CHECK cap.
 */
export function estimateCloroRankCheckCredits(
  keywordCount: number,
  devices: RankTrackingConfig["devices"],
  depth: number,
) {
  const totalTasks = keywordCount * devicesCount(devices);
  const taskRawUsd = cloroGoogleAsyncUsd(depth);
  let costUsd = 0;
  let costCredits = 0;
  for (let offset = 0; offset < totalTasks; offset += MAX_TASKS_PER_POST) {
    const chunkSize = Math.min(MAX_TASKS_PER_POST, totalTasks - offset);
    const callRawUsd = chunkSize * taskRawUsd;
    costUsd += applyBillingMarkupUsd(callRawUsd);
    costCredits += creditsForProviderUsd(callRawUsd);
  }
  return {
    costUsd: roundUsdForBilling(MAX_READS_PER_CHECK * costUsd),
    costCredits: MAX_READS_PER_CHECK * costCredits,
  };
}

function buildCloroGooglePayload(input: SerpQuery) {
  if (!isSupportedLocationCode(input.locationCode)) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Unsupported location code ${input.locationCode} for Cloro SERP lookup.`,
    );
  }
  const country = getIsoCountryCode(input.locationCode).toUpperCase();
  return {
    query: input.keyword,
    country,
    ...(input.languageCode ? { hl: input.languageCode } : {}),
    ...(input.locationName ? { location: input.locationName } : {}),
    device: input.device ?? "desktop",
    pages: pagesForDepth(input.depth ?? SERP_ANALYSIS_DEPTH),
  };
}

// ---------------------------------------------------------------------------
// Sync live Google SERP (interactive SERP reads + websiteResearch)
// ---------------------------------------------------------------------------

export async function fetchCloroLiveSerp(
  input: SerpQuery,
  timeoutMs?: number,
): Promise<DataforseoApiResponse<SerpLiveItem[]>> {
  const depth = input.depth ?? SERP_ANALYSIS_DEPTH;
  return monitorCloro(
    "google",
    buildCloroGooglePayload(input),
    cloroGoogleSyncUsd(depth),
    mapCloroGoogleResultToSerpItems,
    { timeoutMs },
  );
}

export type CloroRankCheckTaskOutcome =
  | { status: "pending" }
  | { status: "failed"; message: string; costUsd: number }
  | { status: "completed"; result: RankCheckResult; costUsd: number };

export async function postCloroRankCheckTasks(input: {
  tasks: RankCheckTaskInput[];
  locationCode: number;
  languageCode: string;
  locationName?: string;
  depth: number;
}): Promise<DataforseoApiResponse<PostedRankCheckTask[]>> {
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
  );
  return {
    data: data.map(({ index, taskId }) => ({
      ...input.tasks[index],
      taskId,
      provider: "cloro",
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
}): Promise<CloroRankCheckTaskOutcome> {
  const outcome = await fetchCloroTaskResult(input.taskId);
  if (outcome.status !== "completed") return outcome;
  const { result: googleResult, costUsd } = outcome;
  try {
    const items = mapCloroGoogleResultToSerpItems(googleResult);
    return {
      status: "completed",
      result: buildRankCheckResult(input, items),
      costUsd,
    };
  } catch (error) {
    // Terminal COMPLETED task whose payload could not be mapped: report failure
    // along with the billed cost so the hold settles accurately without re-polling.
    return {
      status: "failed",
      message:
        error instanceof Error ? error.message : "Failed to parse Cloro SERP",
      costUsd,
    };
  }
}
