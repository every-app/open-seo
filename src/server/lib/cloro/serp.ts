import { z } from "zod";
import { cloroPost, getCloroTask } from "@/server/lib/cloro/client";
import { mapCloroGoogleResultToSerpItems } from "@/server/lib/cloro/serp-mapper";
import {
  DataforseoChargedTaskError,
  isRecord,
  type DataforseoApiCallCost,
  type DataforseoApiResponse,
} from "@/server/lib/dataforseo/envelope";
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

// Cloro Enterprise 5K plan rate: $0.31 per 1,000 credits ($5,000/mo for ~16.39M
// credits; actual ~$0.305/1k, rounded up to Cloro's listed $0.31/1k rate).
export const CLORO_USD_PER_CREDIT = 0.00031;

const BACKGROUND_ASYNC_PRIORITY = 2;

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

const syncMonitorResponseSchema = z.object({
  success: z.literal(true),
  result: z.unknown(),
});

export async function fetchCloroLiveSerp(
  input: SerpQuery,
  timeoutMs?: number,
): Promise<DataforseoApiResponse<SerpLiveItem[]>> {
  const depth = input.depth ?? SERP_ANALYSIS_DEPTH;
  const response = await cloroPost(
    "/v1/monitor/google",
    buildCloroGooglePayload(input),
    { timeoutMs },
  );
  // Only treat an invalid/failed response as billable when Cloro explicitly
  // reports a positive charge in X-Credits-Charged.
  const reportedCredits = response.creditsCharged;
  const explicitBilling: DataforseoApiCallCost | null =
    reportedCredits != null && reportedCredits > 0
      ? {
          path: ["cloro", "v1", "monitor", "google"],
          costUsd: reportedCredits * CLORO_USD_PER_CREDIT,
        }
      : null;

  const envelope = syncMonitorResponseSchema.safeParse(response.json);
  if (!envelope.success) {
    if (explicitBilling) {
      throw new DataforseoChargedTaskError(
        "Cloro returned an invalid monitor response",
        explicitBilling,
      );
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Cloro returned an invalid monitor response",
    );
  }
  try {
    const data = mapCloroGoogleResultToSerpItems(envelope.data.result);
    const credits = reportedCredits ?? cloroGoogleSyncCredits(depth);
    return {
      data,
      billing: {
        path: ["cloro", "v1", "monitor", "google"],
        costUsd: credits * CLORO_USD_PER_CREDIT,
      },
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to parse Cloro SERP";
    if (explicitBilling) {
      throw new DataforseoChargedTaskError(message, explicitBilling);
    }
    throw error instanceof AppError
      ? error
      : new AppError("INTERNAL_ERROR", message);
  }
}

// ---------------------------------------------------------------------------
// Async batch tasks (bulk rank checks inside durable RankCheckWorkflow)
// ---------------------------------------------------------------------------

const batchTaskResultSchema = z.discriminatedUnion("success", [
  z.object({
    success: z.literal(true),
    index: z.number().int().nonnegative(),
    task: z.object({ id: z.string().min(1) }).passthrough(),
    credits: z.object({ creditsToCharge: z.number().nonnegative() }),
  }),
  z.object({
    success: z.literal(false),
    index: z.number().int().nonnegative(),
    error: z
      .object({
        code: z.string().optional(),
        message: z.string().optional(),
      })
      .optional(),
  }),
]);

const batchTaskResponseSchema = z.object({
  success: z.literal(true),
  results: z.array(batchTaskResultSchema),
});

const taskStatusResponseSchema = z.object({
  task: z
    .object({
      id: z.string(),
      status: z.enum(["QUEUED", "PROCESSING", "COMPLETED", "FAILED"]),
    })
    .passthrough(),
  credits: z
    .object({
      creditsToCharge: z.number().nonnegative().optional(),
      creditsCharged: z.number().nonnegative().nullable().optional(),
    })
    .optional(),
  response: z.unknown().optional(),
});

const failedTaskPayloadSchema = z.object({
  error: z
    .object({
      code: z.string().optional(),
      message: z.string().optional(),
    })
    .optional(),
});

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
  if (input.tasks.length === 0 || input.tasks.length > MAX_TASKS_PER_POST) {
    throw new AppError(
      "INTERNAL_ERROR",
      `Cloro batch accepts 1-${MAX_TASKS_PER_POST} tasks, got ${input.tasks.length}`,
    );
  }
  const response = await cloroPost(
    "/v1/async/task/batch",
    input.tasks.map((task) => ({
      taskType: "GOOGLE",
      priority: BACKGROUND_ASYNC_PRIORITY,
      payload: buildCloroGooglePayload({
        keyword: task.keyword,
        locationCode: input.locationCode,
        languageCode: input.languageCode,
        locationName: input.locationName,
        device: task.device,
        depth: input.depth,
      }),
    })),
  );
  const parsed = batchTaskResponseSchema.safeParse(response.json);
  if (!parsed.success) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Cloro returned an invalid batch task response",
    );
  }

  const posted: PostedRankCheckTask[] = [];
  const seenIndexes = new Set<number>();
  const seenTaskIds = new Set<string>();
  let costUsd = 0;
  for (const entry of parsed.data.results) {
    const task = input.tasks[entry.index];
    if (!entry.success || !task) {
      if (!entry.success) {
        console.warn("cloro.batch.rejected-entry", entry.error?.code);
      }
      continue;
    }
    if (seenIndexes.has(entry.index) || seenTaskIds.has(entry.task.id)) {
      console.warn("cloro.batch.duplicate-entry", entry.index);
      continue;
    }
    seenIndexes.add(entry.index);
    seenTaskIds.add(entry.task.id);
    costUsd += entry.credits.creditsToCharge * CLORO_USD_PER_CREDIT;
    posted.push({ ...task, taskId: entry.task.id, provider: "cloro" });
  }

  return {
    data: posted,
    billing: {
      path: ["cloro", "v1", "async", "task", "batch"],
      costUsd,
    },
  };
}

/** Collects one queued Cloro rank check task and reports its terminal billed cost. */
export async function fetchCloroRankCheckTaskResult(input: {
  taskId: string;
  keywordId: string;
  keyword: string;
  targetDomain: string;
}): Promise<CloroRankCheckTaskOutcome> {
  const response = await getCloroTask(input.taskId);
  const parsed = taskStatusResponseSchema.safeParse(response.json);
  if (!parsed.success) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Cloro returned an invalid async task status response",
    );
  }

  const { status } = parsed.data.task;
  if (status === "QUEUED" || status === "PROCESSING") {
    return { status: "pending" };
  }
  if (status === "FAILED") {
    const errorBody = failedTaskPayloadSchema.safeParse(parsed.data.response);
    const message =
      (errorBody.success && errorBody.data.error?.message) ||
      "Cloro task failed";
    // Cloro charges 0 for failed tasks; honor creditsCharged if ever non-zero.
    const costUsd =
      (parsed.data.credits?.creditsCharged ?? 0) * CLORO_USD_PER_CREDIT;
    return { status: "failed", message, costUsd };
  }

  const chargedCredits =
    parsed.data.credits?.creditsCharged ??
    parsed.data.credits?.creditsToCharge ??
    0;
  const costUsd = chargedCredits * CLORO_USD_PER_CREDIT;
  const rawResponse = parsed.data.response;
  const googleResult =
    isRecord(rawResponse) && isRecord(rawResponse.result)
      ? rawResponse.result
      : rawResponse;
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
