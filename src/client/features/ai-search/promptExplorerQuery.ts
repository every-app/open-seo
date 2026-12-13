import { identity, sortBy } from "remeda";
import { explorePrompt } from "@/serverFunctions/ai-search";
import type {
  PromptExplorerModel,
  PromptExplorerResult,
  PromptExplorerModelResult,
  WebSearchCountrySelection,
} from "@/types/schemas/ai-search";

/** One Prompt Explorer search, as the URL and its search tab hold it. */
export type PromptExplorerSearch = {
  prompt: string;
  highlightBrand: string;
  models: PromptExplorerModel[];
  webSearch: boolean;
  webSearchCountryCode: WebSearchCountrySelection;
};

// Answers are billed per model, so, like keyword research, a finished search
// stays cached for a day and switching back to its tab never asks again.
export const PROMPT_EXPLORER_STALE_TIME_MS = 24 * 60 * 60 * 1000;

export function buildPromptExplorerQueryKey(
  projectId: string,
  search: PromptExplorerSearch,
) {
  return [
    "prompt-explorer",
    projectId,
    search.prompt.trim(),
    sortBy(search.models, identity()).join(","),
    search.webSearch,
    search.webSearchCountryCode,
    search.highlightBrand.trim(),
  ];
}

export async function promptExplorerQueryFn(
  projectId: string,
  search: PromptExplorerSearch,
  onAnswer?: (preview: PromptExplorerResult) => void,
): Promise<PromptExplorerResult> {
  const response = await explorePrompt({
    data: {
      progressive: !!onAnswer,
      projectId,
      prompt: search.prompt.trim(),
      models: search.models,
      highlightBrand: search.highlightBrand.trim() || undefined,
      webSearch: search.webSearch,
      webSearchCountryCode:
        search.webSearchCountryCode === "default"
          ? undefined
          : search.webSearchCountryCode,
    },
  });
  if ("results" in response) return response;
  const { answers, ...info } = response;
  const results: PromptExplorerModelResult[] = [];
  // Keep model order stable even when the last model answers first. Wait
  // for all outcomes before surfacing an account-level failure or retrying.
  const settled = await Promise.allSettled(
    answers.map(async (answer, index) => {
      const entry = await answer;
      results[index] = entry;
      if (
        entry.status === "success" ||
        results.some((r) => r.status === "success")
      )
        onAnswer?.({ ...info, results: results.filter(Boolean) });
    }),
  );
  for (const answer of settled)
    if (answer.status === "rejected") throw answer.reason;
  return { ...info, results };
}
