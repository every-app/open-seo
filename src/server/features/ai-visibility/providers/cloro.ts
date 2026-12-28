import type { AiReservation, PromptResearchCheck } from "./search";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { meterProviderCalls, postSearchBatch } from "@/server/billing/search";
import { terminalSearchCost } from "@/server/billing/searchCharges";
import { CLORO_INTERACTIVE_TIMEOUT_MS } from "@/server/lib/cloro/metered";
import { inDataforseoSlot } from "@/server/lib/dataforseo/request-slots";
import { CloroLiveSearch, type CloroMonitor } from "@/server/lib/cloro/client";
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

function payload(
  engine: AiEngine,
  prompt: string,
  market: Market,
  forceWebSearch = false,
) {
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
    // Only Prompt Research requires a web search for citations.
    ...(engine === "chatgpt" ? { disableWebSearch: !forceWebSearch } : {}),
  };
}

export function cloroLiveAnswers(
  customer: BillingCustomerContext,
  market: Market,
  tasks: { engine: AiEngine; prompt: string }[],
  research?: PromptResearchCheck,
) {
  return meterProviderCalls(
    research ?? {
      customer,
      provider: "cloro",
      creditFeature: "ai_prompt_responses",
    },
    tasks.map(({ engine, prompt }) => {
      const { monitor, estimatedUsd } = cloroRequest(engine, "live");
      return {
        estimatedUsd,
        execute: () =>
          inDataforseoSlot(() => {
            const timeoutMs = research
              ? research.deadline - Date.now()
              : CLORO_INTERACTIVE_TIMEOUT_MS;
            if (timeoutMs <= 0)
              throw new AppError(
                "UPSTREAM_UNAVAILABLE",
                "Answer collection timed out.",
              );
            return monitorCloro(
              monitor,
              payload(engine, prompt, market, !!research),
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
              {
                timeoutMs,
                finishReservedSlot: research?.finishCloro,
                retryFor: research ? undefined : CloroLiveSearch.AiVisibility,
              },
            );
          }),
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
    reservation,
  }: {
    engine: AiEngine;
    tasks: { tag: string; prompt: string }[];
    reservation?: AiReservation;
  },
  onRejected?: (tag: string, upstream: boolean, code?: string) => void,
) {
  const { monitor, estimatedUsd } = cloroRequest(engine, "queued");
  const legacy = reservation && reservation.postedCostUsd === undefined;
  return postSearchBatch({
    customer,
    provider: "cloro",
    creditFeature: "ai_prompt_responses",
    reservation,
    estimatedUsd: tasks.length * estimatedUsd,
    execute: () =>
      inDataforseoSlot(async () => {
        const { data, billing } = await postCloroTasks(
          monitor,
          tasks.map(({ prompt }) => payload(engine, prompt, market)),
          (index, upstream, code) =>
            onRejected?.(tasks[index].tag, upstream, code),
        );
        return {
          data: data.map(({ index, taskId, quoteUsd }) => ({
            tag: tasks[index].tag,
            taskId,
            // The original delivery-based reservation stores its quoted price.
            ...(legacy
              ? { costUsd: quoteUsd }
              : { costUsd: 0, confirmedChargesOnly: true as const }),
          })),
          billing,
        };
      }),
  });
}

export async function readCloroAnswer(task: {
  taskId: string;
  engine: AiEngine;
  confirmedChargesOnly?: true;
}) {
  const outcome = await fetchCloroTaskResult(task.taskId);
  if (outcome.status === "pending") return outcome;
  const costUsd = terminalSearchCost(task, outcome);
  if (outcome.status === "failed")
    return {
      status: "failed",
      kind: "task_failed",
      costUsd,
      charged: costUsd > 0,
      providerCode: outcome.providerCode,
      code: "UPSTREAM_UNAVAILABLE",
      retryable: outcome.upstreamFailure,
    } as const;
  const answer = parseCloroAnswer(outcome.result, task.engine);
  if (!answer)
    return {
      status: "failed",
      kind: "invalid_response",
      costUsd,
      charged: costUsd > 0,
      code: "INTERNAL_ERROR",
      retryable: false,
    } as const;
  return { status: "completed", answer, costUsd } as const;
}
