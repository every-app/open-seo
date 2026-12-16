import { generateText, tool } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { getResearchModel, requireOpenRouterCostUsd } from "./openrouter";

vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: vi.fn(),
  isEveryAppServerAuthMode: async () => false,
  getOptionalEnvValue: async (key: string) =>
    key === "OPENROUTER_BASE_URL" ? "https://custom.example/v1" : "custom",
}));

// A self-host's OPENROUTER_BASE_URL server reports token usage but no cost.
const noCost = { openrouter: { usage: { promptTokens: 10 } } };

beforeEach(() => {
  vi.mocked(isHostedServerAuthMode).mockResolvedValue(false);
});

it("treats a missing cost as free off hosted, and refuses it on hosted", async () => {
  await expect(requireOpenRouterCostUsd(noCost)).resolves.toBe(0);
  vi.mocked(isHostedServerAuthMode).mockResolvedValue(true);
  await expect(requireOpenRouterCostUsd(noCost)).rejects.toThrow();
});

function mockCompletion(message: object, finishReason = "stop") {
  vi.stubGlobal("fetch", async () =>
    Response.json({
      id: "chatcmpl-1",
      object: "chat.completion",
      created: 1700000000,
      model: "custom",
      choices: [
        {
          index: 0,
          message: { role: "assistant", reasoning_content: null, ...message },
          finish_reason: finishReason,
        },
      ],
    }),
  );
  return getResearchModel("low");
}

describe("getResearchModel with a custom endpoint", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([{}, { tool_calls: null }])(
    "returns text with message fields %j",
    async (fields) => {
      const model = await mockCompletion({ content: "Hello", ...fields });
      const result = await generateText({ model, prompt: "Hi" });

      expect(result.text).toBe("Hello");
    },
  );

  it("preserves function calls and their arguments", async () => {
    const model = await mockCompletion(
      {
        content: null,
        tool_calls: [
          {
            id: "call-1",
            type: "function",
            function: { name: "lookup", arguments: '{"query":"seo"}' },
          },
        ],
      },
      "tool_calls",
    );
    const result = await generateText({
      model,
      prompt: "Look up seo",
      tools: {
        lookup: tool({ inputSchema: z.object({ query: z.string() }) }),
      },
    });

    expect(result.toolCalls).toMatchObject([
      { toolName: "lookup", input: { query: "seo" } },
    ]);
  });
});
