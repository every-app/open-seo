import { generateText, tool } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { buildChatAgentModel } from "./openrouter";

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
  return buildChatAgentModel(
    { apiKey: "test", baseURL: "https://custom.example/v1" },
    "custom",
  );
}

describe("buildChatAgentModel with a custom endpoint", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([{}, { tool_calls: null }])(
    "returns text with message fields %j",
    async (fields) => {
      const model = mockCompletion({ content: "Hello", ...fields });
      const result = await generateText({ model, prompt: "Hi" });

      expect(result.text).toBe("Hello");
    },
  );

  it("preserves function calls and their arguments", async () => {
    const model = mockCompletion(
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
