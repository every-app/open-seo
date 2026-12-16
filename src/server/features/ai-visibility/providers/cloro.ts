import type { BillingCustomerContext } from "@/server/billing/subscription";
import {
  fetchCloroLiveBatch,
  postCloroOnHold,
} from "@/server/lib/cloro/metered";
import { cloroErrorCode, type CloroMonitor } from "@/server/lib/cloro/client";
import { cloroAiUsd } from "@/server/lib/cloro/pricing";
import {
  fetchCloroTaskResult,
  monitorCloro,
  postCloroTasks,
} from "@/server/lib/cloro/tasks";
import { AppError, asAppError } from "@/server/lib/errors";
import { DataforseoChargedTaskError } from "@/server/lib/dataforseo/envelope";
import type { ErrorCode } from "@/shared/error-codes";
import { aiEngineUsesModelApi, type AiEngine } from "@/shared/ai-visibility";
import { getIsoCountryCode } from "@/shared/keyword-locations";
import { parseCloroAnswer } from "./aiEvidence";

interface Market {
  locationCode: number;
  languageCode: string;
}

export interface CloroFailure {
  kind:
    | "task_failed"
    | "invalid_response"
    | "http"
    | "timeout"
    | "request"
    | "rejected"
    | "missing_receipt";
  providerCode?: string;
  httpStatus?: number;
}

export function cloroRequestFailure(error: unknown): CloroFailure {
  const appError = asAppError(error);
  const details = appError?.details;
  return {
    kind: details?.httpStatus
      ? "http"
      : appError?.name === "CloroTimeoutError"
        ? "timeout"
        : error instanceof DataforseoChargedTaskError ||
            details?.kind === "invalid_response"
          ? "invalid_response"
          : "request",
    httpStatus: details?.httpStatus ? Number(details.httpStatus) : undefined,
    providerCode: details?.providerCode,
  };
}

export function logCloroAnswerFailure(
  runId: string,
  task: { tag: string; engine: AiEngine },
  stage: "live" | "post" | "read" | "late" | "poll",
  code: ErrorCode,
  failure: CloroFailure,
) {
  const event =
    stage === "poll"
      ? "cloro.ai-visibility.poll-failed"
      : "cloro.ai-visibility.answer-failed";
  console.warn(event, {
    event,
    runId,
    observationId: task.tag,
    engine: task.engine,
    stage,
    code,
    kind: failure.kind,
    providerCode: cloroErrorCode.safeParse(failure.providerCode).data,
    httpStatus: failure.httpStatus,
  });
}

function cloroRequest(engine: AiEngine, mode: "live" | "queued") {
  if (aiEngineUsesModelApi(engine))
    throw new AppError("INTERNAL_ERROR", `Cloro cannot collect ${engine}`);
  const monitor: CloroMonitor =
    engine === "google_ai_overview"
      ? "google"
      : engine === "google_ai_mode"
        ? "aimode"
        : engine;
  return { monitor, estimatedUsd: cloroAiUsd(engine, mode) };
}

function payload(engine: AiEngine, prompt: string, market: Market) {
  const country = getIsoCountryCode(market.locationCode).toUpperCase();
  const hl = market.languageCode;
  if (engine === "google_ai_overview")
    return {
      query: prompt,
      country,
      hl,
      include: { aioverview: { markdown: true } },
    };
  return {
    prompt,
    country,
    include: { markdown: true },
    ...(engine === "google_ai_mode" ? { hl } : {}),
    // Match the existing tracker: let ChatGPT decide when to search.
    ...(engine === "chatgpt" ? { disableWebSearch: true } : {}),
  };
}

export function cloroLiveAnswers(
  customer: BillingCustomerContext,
  market: Market,
  tasks: { engine: AiEngine; prompt: string }[],
) {
  return fetchCloroLiveBatch(
    customer,
    "ai_prompt_responses",
    tasks.map(({ engine, prompt }) => {
      const { monitor, estimatedUsd } = cloroRequest(engine, "live");
      return {
        estimatedUsd,
        fetch: (timeoutMs) =>
          monitorCloro(
            monitor,
            payload(engine, prompt, market),
            estimatedUsd,
            (raw) => {
              const answer = parseCloroAnswer(raw, engine);
              if (!answer)
                throw new AppError(
                  "INTERNAL_ERROR",
                  "Cloro returned an invalid answer",
                  { kind: "invalid_response" },
                );
              return { status: "completed", answer } as const;
            },
            { timeoutMs, retryConcurrency: true },
          ),
      };
    }),
  );
}

export function postCloroAnswers(
  customer: BillingCustomerContext,
  market: Market,
  {
    engine,
    tasks,
  }: { engine: AiEngine; tasks: { tag: string; prompt: string }[] },
  onRejected?: (tag: string, code?: string) => void,
) {
  const { monitor, estimatedUsd } = cloroRequest(engine, "queued");
  return postCloroOnHold(
    customer,
    "ai_prompt_responses",
    tasks.length * estimatedUsd,
    async () => {
      const { data, billing } = await postCloroTasks(
        monitor,
        tasks.map(({ prompt }) => payload(engine, prompt, market)),
        (index, _upstream, code) => onRejected?.(tasks[index].tag, code),
      );
      return {
        data: data.map(({ index, taskId, costUsd }) => ({
          tag: tasks[index].tag,
          taskId,
          costUsd,
        })),
        billing,
      };
    },
  );
}

export async function readCloroAnswer(task: {
  taskId: string;
  engine: AiEngine;
}) {
  const outcome = await fetchCloroTaskResult(task.taskId);
  if (outcome.status === "pending") return outcome;
  const answer =
    outcome.status === "completed"
      ? parseCloroAnswer(outcome.result, task.engine)
      : null;
  if (!answer) {
    const cloro: CloroFailure =
      outcome.status === "failed"
        ? { kind: "task_failed", providerCode: outcome.providerCode }
        : { kind: "invalid_response" };
    return {
      status: "failed",
      message: "Cloro failed to return a valid answer",
      cloro,
      code:
        outcome.status === "failed" ? "UPSTREAM_UNAVAILABLE" : "INTERNAL_ERROR",
      retryable: false,
    } as const;
  }
  return { status: "completed", answer, costUsd: outcome.costUsd } as const;
}
