import type { BillingCustomerContext } from "@/server/billing/subscription";
import {
  fetchCloroLiveBatch,
  postCloroOnHold,
} from "@/server/lib/cloro/metered";
import type { CloroMonitor } from "@/server/lib/cloro/client";
import { cloroAiUsd } from "@/server/lib/cloro/pricing";
import {
  fetchCloroTaskResult,
  monitorCloro,
  postCloroTasks,
} from "@/server/lib/cloro/tasks";
import { AppError } from "@/server/lib/errors";
import { aiEngineUsesModelApi, type AiEngine } from "@/shared/ai-visibility";
import { getIsoCountryCode } from "@/shared/keyword-locations";
import { parseCloroAnswer } from "./aiEvidence";

interface Market {
  locationCode: number;
  languageCode: string;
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
  if (!answer)
    return {
      status: "failed",
      message: "Cloro failed to return a valid answer",
      code:
        outcome.status === "failed" ? "UPSTREAM_UNAVAILABLE" : "INTERNAL_ERROR",
      retryable: false,
    } as const;
  return { status: "completed", answer, costUsd: outcome.costUsd } as const;
}
