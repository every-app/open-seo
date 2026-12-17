import { supportsWebSearchCountry } from "@/shared/prompt-search-countries";
import {
  llmResponseResultSchema,
  type LlmResponseResult,
} from "@/server/lib/dataforseoLlmSchemas";
import { createDataforseoBillingClassifier } from "@/server/lib/dataforseoBillingClassification";
import { AppError } from "@/server/lib/errors";
import { dataforseoPost } from "@/server/lib/dataforseo/core";
import {
  isKnownLlmModelName,
  type LlmResponseModelSlug,
} from "@/server/lib/dataforseo/llm-models";
import {
  assertOk,
  dataforseoChargeUsd,
  buildTaskBilling,
  isRecord,
  type DataforseoApiResponse,
  type DataforseoTaskLike,
} from "@/server/lib/dataforseo/envelope";

const classifyAiSearchError = createDataforseoBillingClassifier({
  pathPrefix: "/ai_optimization/",
  billingIssueCode: "AI_SEARCH_BILLING_ISSUE",
  billingIssueMessage:
    "The connected DataForSEO account has a billing or balance issue",
});

const assertOptions = (path: string) =>
  ({ classify: classifyAiSearchError, classifyPath: path }) as const;

function clampLimit(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.floor(value)));
}

export const LLM_RESPONSE_WEB_SEARCH_DEFAULT = true;

function firstResult(task: DataforseoTaskLike): Record<string, unknown> | null {
  const first = task.result?.[0];
  return isRecord(first) ? first : null;
}

// ---------------------------------------------------------------------------
// LLM Responses (per-model)
// ---------------------------------------------------------------------------

type LlmResponsesInput = {
  retryConcurrency?: () => boolean;
  userPrompt: string;
  modelSlug: LlmResponseModelSlug;
  modelName: string;
  webSearch?: boolean;
  maxOutputTokens?: number;
  /** Two-letter ISO country code used to geolocate the web-search component. */
  webSearchCountryCode?: string;
};

type LlmResponseRequestFields = {
  user_prompt: string;
  model_name: string;
  web_search: boolean;
  force_web_search?: boolean;
  max_output_tokens: number;
  web_search_country_iso_code?: string;
};

export async function fetchLlmResponse(
  input: LlmResponsesInput,
): Promise<DataforseoApiResponse<LlmResponseResult>> {
  // Fail fast on an unknown model_name: DataForSEO charges for tasks that fail
  // with `Invalid Field: 'model_name'`, so we must never dispatch one. The
  // check runs against the live (cached, free) model catalog so newly released
  // models work without a code change.
  if (!(await isKnownLlmModelName(input.modelSlug, input.modelName))) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Unsupported DataForSEO model_name "${input.modelName}" for ${input.modelSlug}`,
    );
  }

  // `web_search: true` is permission, not an instruction — models regularly
  // answer from parametric memory (observed ~40% search rate for gpt-5) and
  // then return no citations. Claude accepts `force_web_search` to make the
  // search actually happen; every ChatGPT model rejects it with 40501
  // "this model does not support 'force_web_search'" (verified 2026-08-25),
  // and Gemini/Perplexity don't document it, so only Claude gets the field.
  const webSearch = input.webSearch ?? LLM_RESPONSE_WEB_SEARCH_DEFAULT;
  if (
    webSearch &&
    input.webSearchCountryCode &&
    !supportsWebSearchCountry(input.modelSlug, input.webSearchCountryCode)
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Unsupported web-search country ${input.webSearchCountryCode} for ${input.modelSlug}`,
    );
  }
  // The country only geolocates the search: every model rejects it with 40501
  // "you must enable 'web_search'" when search is off (verified 2026-09-30).
  // DataForSEO's Gemini endpoint rejects it with a 40501 "Invalid Field" error.
  const fields: LlmResponseRequestFields = {
    user_prompt: input.userPrompt,
    model_name: input.modelName,
    web_search: webSearch,
    ...(webSearch && input.modelSlug === "claude"
      ? { force_web_search: true }
      : {}),
    max_output_tokens: clampLimit(input.maxOutputTokens ?? 1024, 256, 4096),
    ...(webSearch && input.webSearchCountryCode
      ? { web_search_country_iso_code: input.webSearchCountryCode }
      : {}),
  };

  const endpoint = `/v3/ai_optimization/${input.modelSlug}/llm_responses/live`;
  const response = await dataforseoPost(
    endpoint,
    [fields],
    // A billed live call must never be replayed on an ambiguous 5xx.
    {
      classify: classifyAiSearchError,
      maxServerErrorRetries: 0,
      retryLimits: input.retryConcurrency ?? true,
    },
  );

  const task = assertOk(response, assertOptions(endpoint));
  const costUsd = dataforseoChargeUsd(response);
  const result = llmResponseResultSchema.safeParse(firstResult(task) ?? {});
  if (!result.success) {
    throw new AppError(
      "INTERNAL_ERROR",
      "DataForSEO llm_responses returned an invalid response shape",
      costUsd > 0 ? { chargedUsd: String(costUsd) } : undefined,
    );
  }
  return {
    data: result.data,
    billing:
      costUsd > 0
        ? { path: endpoint.slice(1).split("/"), costUsd }
        : buildTaskBilling(task),
  };
}
