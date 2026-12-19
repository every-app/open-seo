import { expect, it, vi } from "vitest";
import { explorePrompt } from "@/serverFunctions/ai-search";
import { promptExplorerQueryFn } from "./promptExplorerQuery";
import type { PromptExplorerModelResult } from "@/types/schemas/ai-search";

vi.mock("@/serverFunctions/ai-search", () => ({ explorePrompt: vi.fn() }));

it("shows the fast answer first while keeping the final comparison in request order", async () => {
  let finish!: (value: PromptExplorerModelResult) => void;
  const slow = new Promise<PromptExplorerModelResult>((resolve) => {
    finish = resolve;
  });
  const fast: PromptExplorerModelResult = {
    status: "success",
    model: "claude",
    modelName: null,
    text: "Fast answer",
    citations: [],
    fanOutQueries: [],
    brandMentioned: null,
    outputTokens: null,
    webSearch: false,
    webSearchCountryCode: null,
  };
  const prompt = "Best coffee beans?";
  vi.mocked(explorePrompt).mockResolvedValueOnce({
    prompt,
    highlightBrand: null,
    fetchedAt: "2026-09-29T01:00:00Z",
    answers: [slow, Promise.resolve(fast)],
  });
  const show = vi.fn();
  const pending = promptExplorerQueryFn(
    "project",
    {
      prompt,
      models: ["chat_gpt", "claude"],
      highlightBrand: "",
      webSearch: false,
      webSearchCountryCode: "default",
    },
    show,
  );
  await vi.waitFor(() =>
    expect(show.mock.calls[0]?.[0]).toMatchObject({ results: [fast] }),
  );
  const late = { ...fast, model: "chat_gpt" as const, text: "Slow answer" };
  finish(late);
  expect((await pending).results).toEqual([late, fast]);
  expect(explorePrompt).toHaveBeenCalledOnce();
});
