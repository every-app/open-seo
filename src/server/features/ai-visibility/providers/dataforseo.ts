import type { BillingCustomerContext } from "@/server/billing/subscription";
import {
  createDataforseoClient,
  fetchAiTrackingTaskResult,
  type AiTrackingAnswer,
} from "@/server/lib/dataforseo";
import { resolveLatestLlmModelName } from "@/server/lib/dataforseo/llm-models";
import type { AiEngine, AiModelApiEngine } from "@/shared/ai-visibility";
import { getIsoCountryCode } from "@/shared/keyword-locations";
import { parseDataforseoAnswer, parseLlmResponseAnswer } from "./aiEvidence";
import type { AiSearchProvider, Answer } from "./search";

function normalize(result: AiTrackingAnswer, engine: AiEngine): Answer {
  if (result.status === "failed")
    return {
      status: "failed",
      kind: "task_failed",
      code: result.code,
      retryable: result.retryable,
      charged: result.charged,
      providerCode: result.providerCode,
    };
  const answer = parseDataforseoAnswer(result.result, engine);
  return answer
    ? { status: "completed", answer }
    : {
        status: "failed",
        kind: "invalid_response",
        code: "INTERNAL_ERROR",
        retryable: false,
      };
}

export const dataforseo: AiSearchProvider = {
  async live(customer, market, tasks, retryConcurrency, research) {
    const results = await createDataforseoClient(
      customer,
    ).aiSearch.trackingLiveBatch(
      tasks.map((task, index) => ({
        retryConcurrency: () => retryConcurrency(index),
        engine: task.engine,
        task,
        ...market,
        ...(research && { forceWebSearch: true, deadline: research.deadline }),
      })),
      research,
    );
    return results.map((result, i) =>
      result.status === "fulfilled"
        ? {
            status: "fulfilled",
            value: normalize(result.value, tasks[i].engine),
          }
        : result,
    );
  },
  submit(customer, market, batch, onRejected) {
    return createDataforseoClient(customer).aiSearch.trackingTaskPost({
      ...market,
      engine: batch.engine,
      tasks: batch.tasks,
      reservation: batch.reservation,
      onUpstreamFailure: (tag, status, charged) =>
        onRejected(tag, true, status, charged),
    });
  },
  async poll(task) {
    const result = await fetchAiTrackingTaskResult(task);
    if (result.status === "pending") return result;
    const answer = normalize(result, task.engine);
    if (answer.status === "failed" && (task.costUsd > 0 || task.charged))
      answer.charged = true;
    return answer;
  },
};

// Claude and Perplexity use the model API in both manual and scheduled runs.
export async function modelSearch(
  customer: BillingCustomerContext,
  locationCode: number,
  modelSlug: AiModelApiEngine,
) {
  const client = createDataforseoClient(customer);
  const modelName = await resolveLatestLlmModelName(modelSlug);
  const webSearchCountryCode = getIsoCountryCode(locationCode).toUpperCase();
  return async (
    userPrompt: string,
    retryConcurrency: () => boolean,
  ): Promise<Answer> => {
    const result = await client.aiSearch.llmResponse({
      modelSlug,
      modelName,
      userPrompt,
      retryConcurrency,
      webSearch: true,
      webSearchCountryCode,
      // Leave room for hidden reasoning as well as the visible answer.
      maxOutputTokens: 4096,
    });
    return { status: "completed", answer: parseLlmResponseAnswer(result) };
  };
}
