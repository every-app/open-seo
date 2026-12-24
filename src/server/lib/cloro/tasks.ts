import { z } from "zod";
import {
  cloroErrorCode,
  cloroPost,
  getCloroTask,
  type CloroMonitor,
} from "./client";
import { CLORO_USD_PER_CREDIT } from "./pricing";
import {
  DataforseoChargedTaskError,
  isRecord,
  type DataforseoApiResponse,
} from "@/server/lib/dataforseo/envelope";
import { AppError } from "@/server/lib/errors";
import { MAX_TASKS_PER_POST } from "@/shared/rank-tracking";

const BACKGROUND_ASYNC_PRIORITY = 2;
const syncMonitorResponseSchema = z.object({
  success: z.literal(true),
  result: z.unknown(),
});

export async function monitorCloro<T>(
  monitor: CloroMonitor,
  payload: object,
  parse: (result: unknown) => T,
  options: { timeoutMs?: number; retryConcurrency?: () => boolean },
): Promise<DataforseoApiResponse<T>> {
  const response = await cloroPost(`/v1/monitor/${monitor}`, payload, options);
  const path = ["cloro", "v1", "monitor", monitor];
  const charged = response.creditsCharged;
  if (charged === null) console.warn("cloro.missing-live-charge", { monitor });
  const costUsd = (charged ?? 0) * CLORO_USD_PER_CREDIT;
  try {
    const envelope = syncMonitorResponseSchema.safeParse(response.json);
    if (!envelope.success)
      throw new AppError(
        "INTERNAL_ERROR",
        "Cloro returned an invalid monitor response",
        { kind: "invalid_response" },
      );
    return { data: parse(envelope.data.result), billing: { path, costUsd } };
  } catch (error) {
    // An invalid response is billable only with an explicit positive charge.
    const message =
      error instanceof Error ? error.message : "Failed to parse Cloro response";
    if (charged !== null && charged > 0)
      throw new DataforseoChargedTaskError(message, { path, costUsd });
    throw error instanceof AppError
      ? error
      : new AppError("INTERNAL_ERROR", message);
  }
}

const batchTaskResultSchema = z.discriminatedUnion("success", [
  z.object({
    success: z.literal(true),
    index: z.number().int().nonnegative(),
    task: z.object({ id: z.string().min(1) }).passthrough(),
    credits: z
      .object({ creditsToCharge: z.number().nonnegative() })
      .optional()
      .catch(undefined),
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
      taskType: z
        .enum(["GOOGLE", "CHATGPT", "GEMINI", "AIMODE"])
        .optional()
        .catch(undefined),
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
      code: cloroErrorCode.optional().catch(undefined),
      message: z.string().optional().catch(undefined),
    })
    .optional(),
});

interface Receipt {
  index: number;
  taskId: string;
  quoteUsd: number;
}

function isUpstreamError(code: string | undefined) {
  return code === "INTERNAL_SERVER_ERROR" || code === "UPSTREAM_ERROR";
}

/** Cloro may reject individual entries or return them out of order. */
export async function postCloroTasks(
  monitor: CloroMonitor,
  payloads: object[],
  onRejected?: (index: number, upstream: boolean, code?: string) => void,
): Promise<DataforseoApiResponse<Receipt[]>> {
  if (payloads.length === 0 || payloads.length > MAX_TASKS_PER_POST) {
    throw new AppError(
      "INTERNAL_ERROR",
      `Cloro batch accepts 1-${MAX_TASKS_PER_POST} tasks, got ${payloads.length}`,
    );
  }
  const response = await cloroPost(
    "/v1/async/task/batch",
    payloads.map((payload) => ({
      taskType: monitor.toUpperCase(),
      priority: BACKGROUND_ASYNC_PRIORITY,
      payload,
    })),
  );
  const parsed = batchTaskResponseSchema.safeParse(response.json);
  if (!parsed.success) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Cloro returned an invalid batch task response",
      { kind: "invalid_response" },
    );
  }

  const posted: Receipt[] = [];
  const seenIndexes = new Set<number>();
  const seenTaskIds = new Set<string>();
  for (const entry of parsed.data.results) {
    const task = payloads[entry.index];
    if (!entry.success || !task) {
      if (!entry.success) {
        const code = cloroErrorCode.safeParse(entry.error?.code).data;
        const upstream = isUpstreamError(code);
        if (task) onRejected?.(entry.index, upstream, code);
        if (task && upstream) {
          console.warn("cloro.upstream-task-failed", {
            event: "cloro.upstream-task-failed",
            path: "/v1/async/task/batch",
            code: entry.error?.code,
          });
        } else console.warn("cloro.batch.rejected-entry");
      }
      continue;
    }
    if (seenIndexes.has(entry.index) || seenTaskIds.has(entry.task.id)) {
      console.warn("cloro.batch.duplicate-entry", entry.index);
      continue;
    }
    seenIndexes.add(entry.index);
    seenTaskIds.add(entry.task.id);
    posted.push({
      index: entry.index,
      taskId: entry.task.id,
      quoteUsd: (entry.credits?.creditsToCharge ?? 0) * CLORO_USD_PER_CREDIT,
    });
  }

  return {
    data: posted,
    billing: {
      path: ["cloro", "v1", "async", "task", "batch"],
      // creditsToCharge is a quote. Only the terminal task reports a charge.
      costUsd: 0,
    },
  };
}

export async function fetchCloroTaskResult(taskId: string) {
  const response = await getCloroTask(taskId);
  const parsed = taskStatusResponseSchema.safeParse(response.json);
  if (!parsed.success) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Cloro returned an invalid async task status response",
      { kind: "invalid_response" },
    );
  }

  const { status } = parsed.data.task;
  if (status === "QUEUED" || status === "PROCESSING") {
    return { status: "pending" } as const;
  }
  if (status === "FAILED") {
    const errorBody = failedTaskPayloadSchema.safeParse(parsed.data.response);
    const message =
      (errorBody.success && errorBody.data.error?.message) ||
      "Cloro task failed";
    // Cloro charges 0 for failed tasks; honor creditsCharged if ever non-zero.
    const costUsd =
      (parsed.data.credits?.creditsCharged ?? 0) * CLORO_USD_PER_CREDIT;
    // Keep vendor messages and paid task receipts out of workflow logs.
    const latency = parsed.data.task.latencyMs;
    const code = errorBody.data?.error?.code;
    const upstreamFailure = isUpstreamError(code);
    const event = upstreamFailure
      ? "cloro.upstream-task-failed"
      : "cloro.task-failed";
    console.warn(event, {
      event,
      path: "/v1/async/task",
      taskType: parsed.data.task.taskType,
      status: code ?? status,
      retriesExhausted:
        message === "Task failed after max retries" ? true : undefined,
      latencyMs: typeof latency === "number" ? latency : undefined,
    });
    return {
      status: "failed",
      message,
      costUsd,
      upstreamFailure,
      providerCode: code,
    } as const;
  }

  const reported = parsed.data.credits?.creditsCharged;
  if (reported == null)
    console.warn("cloro.missing-terminal-charge", {
      taskType: parsed.data.task.taskType,
    });
  const costUsd = (reported ?? 0) * CLORO_USD_PER_CREDIT;
  const quote = parsed.data.credits?.creditsToCharge;
  const legacyQuoteUsd =
    reported == null && quote !== undefined
      ? quote * CLORO_USD_PER_CREDIT
      : undefined;
  const rawResponse = parsed.data.response;
  const result =
    isRecord(rawResponse) && isRecord(rawResponse.result)
      ? rawResponse.result
      : rawResponse;
  return { status: "completed", result, costUsd, legacyQuoteUsd } as const;
}
