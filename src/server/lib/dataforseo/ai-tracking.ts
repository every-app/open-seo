import { dataforseoGet, dataforseoPost } from "@/server/lib/dataforseo/core";
import { MAX_TASKS_PER_POST } from "@/server/lib/dataforseo/shared";
import {
  isNoResultsTask,
  isTaskInProgress,
  isUpstreamFailureStatus,
  dataforseoChargeUsd,
  type DataforseoApiResponse,
  type DataforseoTaskLike,
  failedResponseError,
} from "@/server/lib/dataforseo/envelope";
import { AppError } from "@/server/lib/errors";
import type { ErrorCode } from "@/shared/error-codes";
import {
  aiEngineUsesModelApi,
  type AiEngine,
  type AiModelApiEngine,
} from "@/shared/ai-visibility";

// AI visibility tracking endpoints. Scheduled runs use the standard queue:
// task_post, then a free task_get/advanced by task ID. Manual runs use
// live/advanced, one prompt per call.
// https://docs.dataforseo.com/v3/ai_optimization/chat_gpt/llm_scraper/overview/
// https://docs.dataforseo.com/v3/serp/google/organic/overview/
// https://docs.dataforseo.com/v3/serp/google/ai_mode/overview/
const AI_TRACKING_ENDPOINTS: Record<
  Exclude<AiEngine, AiModelApiEngine>,
  string
> = {
  chatgpt: "/v3/ai_optimization/chat_gpt/llm_scraper",
  gemini: "/v3/ai_optimization/gemini/llm_scraper",
  google_ai_overview: "/v3/serp/google/organic",
  google_ai_mode: "/v3/serp/google/ai_mode",
};

/** Live engines have no LLM Scraper: their answers come from the live API. */
function trackingEndpoint(engine: AiEngine): string {
  if (aiEngineUsesModelApi(engine))
    throw new AppError("INTERNAL_ERROR", `${engine} answers cannot be queued`);
  return AI_TRACKING_ENDPOINTS[engine];
}

interface AiTrackingTaskInput {
  /** Echoed back by DataForSEO; maps a task to its answer row. */
  tag: string;
  prompt: string;
}

interface AiTrackingMarket {
  locationCode: number;
  languageCode: string;
}

// Live answers can take up to 120 seconds, and resolving an AI Overview's
// goto links up to 40 more.
const LIVE_REQUEST_TIMEOUT_MS = 190_000;

export interface PostedAiTrackingTask {
  tag: string;
  taskId: string;
  /** Actual submission charge. Zero when the task is billed at completion. */
  costUsd: number;
  /** A batch charge could not be attributed to individual entries. */
  charged?: boolean;
}

/**
 * The LLM Scraper and AI Mode language lists name three project-market
 * languages differently, and Gemini and AI Mode only offer Brazilian
 * Portuguese. The organic SERP uses the project-market codes.
 */
function providerLanguageCode(engine: AiEngine, languageCode: string) {
  if (engine === "google_ai_overview") return languageCode;
  if (languageCode === "nb") return "no";
  if (languageCode === "tl") return "fil";
  if (languageCode === "pt" && engine !== "chatgpt") return "pt-BR";
  return languageCode;
}

function aiTrackingTaskBody(
  engine: AiEngine,
  market: AiTrackingMarket,
  task: AiTrackingTaskInput,
) {
  return {
    // DataForSEO decodes %-escapes in keywords; escape literal % and +.
    keyword: task.prompt.replace(/%/g, "%25").replace(/\+/g, "%2B"),
    location_code: market.locationCode,
    language_code: providerLanguageCode(engine, market.languageCode),
    // Loads an overview that Google renders after the page. DataForSEO
    // refunds the extra charge when no overview loads. A live search wraps
    // each cited page in a google.com/goto link unless asked to resolve it,
    // for free (the standard queue resolves them by default).
    ...(engine === "google_ai_overview"
      ? { depth: 10, load_async_ai_overview: true, resolve_goto_urls: true }
      : {}),
    tag: task.tag,
  };
}

/**
 * Posts up to 100 prompts for one engine. DataForSEO bills at task_post; the
 * response includes charges even for entries without a usable receipt.
 */
export async function postAiTrackingTasks(
  input: AiTrackingMarket & {
    engine: AiEngine;
    tasks: AiTrackingTaskInput[];
    onUpstreamFailure?: (
      tag: string,
      status: number | undefined,
      charged: boolean,
    ) => void;
  },
): Promise<DataforseoApiResponse<PostedAiTrackingTask[]>> {
  if (input.tasks.length === 0 || input.tasks.length > MAX_TASKS_PER_POST) {
    throw new AppError(
      "INTERNAL_ERROR",
      `task_post accepts 1-${MAX_TASKS_PER_POST} tasks, got ${input.tasks.length}`,
    );
  }
  const endpoint = trackingEndpoint(input.engine);
  const response = await dataforseoPost<
    DataforseoTaskLike & { id?: string; data?: Record<string, unknown> }
  >(
    `${endpoint}/task_post`,
    input.tasks.map((task) => aiTrackingTaskBody(input.engine, input, task)),
  );
  if (!response || response.status_code !== 20000) {
    throw failedResponseError(response, "DataForSEO task_post failed");
  }
  // A charge with no matching item cannot safely be assigned to a free retry.
  const costUsd = dataforseoChargeUsd(response);
  const tasks = response.tasks ?? [];
  const unallocated = costUsd - dataforseoChargeUsd({ tasks }) > 1e-9;
  const posted: PostedAiTrackingTask[] = [];
  for (const entry of tasks) {
    const cost = dataforseoChargeUsd(entry);
    const tag: unknown = entry.data?.tag;
    if (entry.status_code !== 20100 || !entry.id || typeof tag !== "string") {
      if (typeof tag === "string" && isUpstreamFailureStatus(entry.status_code))
        input.onUpstreamFailure?.(
          tag,
          entry.status_code,
          unallocated || cost > 0,
        );
      console.warn("dataforseo.ai_tracking.task_post.rejected-entry", {
        status:
          typeof entry.status_code === "number" ? entry.status_code : undefined,
      });
      continue;
    }
    posted.push({
      tag,
      taskId: entry.id,
      costUsd: cost,
      ...(unallocated && { charged: true }),
    });
  }
  return {
    data: posted,
    billing: {
      path: `${endpoint}/task_post`.slice(1).split("/"),
      costUsd,
    },
  };
}

export type AiTrackingAnswer =
  | {
      status: "failed";
      providerCode?: number;
      charged: boolean;
      code: ErrorCode;
      /** DataForSEO's own backend failed the task, so a new one can succeed. */
      retryable: boolean;
    }
  /** `result` is null when Google returned no results page. */
  | { status: "completed"; result: unknown };
type AiTrackingTaskOutcome = { status: "pending" } | AiTrackingAnswer;

/**
 * Collects one queued answer. Not metered, like fetchRankCheckTaskResult: the
 * task was charged at task_post.
 */
export async function fetchAiTrackingTaskResult(input: {
  engine: AiEngine;
  taskId: string;
}): Promise<AiTrackingTaskOutcome> {
  const response = await dataforseoGet(
    `${trackingEndpoint(input.engine)}/task_get/advanced/${encodeURIComponent(input.taskId)}`,
  );
  const task = response?.tasks?.[0];
  if (!response || response.status_code !== 20000 || !task) {
    throw failedResponseError(response, "DataForSEO task_get failed");
  }
  if (isTaskInProgress(task)) return { status: "pending" };
  return aiTrackingAnswer(task, dataforseoChargeUsd(response) > 0);
}

function aiTrackingAnswer(
  task: DataforseoTaskLike & { result?: unknown[] | null },
  charged: boolean,
): AiTrackingAnswer {
  if (task.status_code !== 20000) {
    if (isNoResultsTask(task)) return { status: "completed", result: null };
    const upstream = isUpstreamFailureStatus(task.status_code);
    return {
      status: "failed",
      providerCode: task.status_code,
      charged,
      // Like assertOk: the provider's own failure, or a request we got wrong.
      code: upstream ? "UPSTREAM_UNAVAILABLE" : "INTERNAL_ERROR",
      retryable: upstream,
    };
  }
  return { status: "completed", result: task.result?.[0] ?? null };
}

/**
 * Fetches one answer from the live endpoint. DataForSEO bills each live call,
 * so this is the metered call. A failed task returns a failed outcome with
 * its charge, so the caller fails only that answer.
 */
export async function fetchAiTrackingLiveAnswer(
  input: AiTrackingMarket & {
    engine: AiEngine;
    task: AiTrackingTaskInput;
    forceWebSearch?: boolean;
    deadline?: number;
    retryConcurrency?: () => boolean;
  },
): Promise<DataforseoApiResponse<AiTrackingAnswer>> {
  const remaining =
    input.deadline === undefined
      ? LIVE_REQUEST_TIMEOUT_MS
      : input.deadline - Date.now();
  if (remaining <= 0)
    throw new AppError("UPSTREAM_UNAVAILABLE", "Answer collection timed out.");
  const endpoint = `${trackingEndpoint(input.engine)}/live/advanced`;
  const response = await dataforseoPost<
    DataforseoTaskLike & { result?: unknown[] | null }
  >(
    endpoint,
    [
      {
        ...aiTrackingTaskBody(input.engine, input, input.task),
        ...(input.forceWebSearch ? { force_web_search: true } : {}),
      },
    ],
    {
      // A billed live call must never be replayed on an ambiguous 5xx.
      maxServerErrorRetries: 0,
      retryLimits: input.retryConcurrency ?? true,
      signal: AbortSignal.timeout(Math.min(remaining, LIVE_REQUEST_TIMEOUT_MS)),
    },
  );
  const task = response?.tasks?.[0];
  if (!response || response.status_code !== 20000 || !task) {
    throw failedResponseError(response, "DataForSEO live request failed");
  }
  const costUsd = dataforseoChargeUsd(response);
  return {
    data: aiTrackingAnswer(task, costUsd > 0),
    billing: { path: endpoint.slice(1).split("/"), costUsd },
  };
}
