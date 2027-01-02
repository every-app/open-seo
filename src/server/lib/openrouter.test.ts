import { generateText, streamText, tool } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  getOptionalEnvValue,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";
import {
  getAgentModel,
  getResearchModel,
  interruptedGenerationCost,
  requireOpenRouterCostUsd,
} from "./openrouter";

vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: vi.fn(),
  isEveryAppServerAuthMode: async () => false,
  getOptionalEnvValue: vi.fn(async (name: string) =>
    name === "OPENROUTER_API_KEY" ? "test" : undefined,
  ),
  getRequiredEnvValue: vi.fn(async () => "test"),
}));

// A self-host's OPENROUTER_BASE_URL server reports token usage but no cost.
const noCost = { openrouter: { usage: { promptTokens: 10 } } };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(getOptionalEnvValue).mockReset();
});

beforeEach(() => {
  vi.mocked(isHostedServerAuthMode).mockResolvedValue(false);
});

it("defaults agent chat and suggested questions to the latest GPT Luna", async () => {
  expect((await getAgentModel())?.modelId).toBe("~openai/gpt-luna-latest");
});

it.each(["research", "suggestion", "chat"])(
  "uses the fallback's answer and cost after a hosted regional rejection for %s",
  async (kind) => {
    vi.mocked(isHostedServerAuthMode).mockResolvedValue(true);
    const requests: { model: string; provider?: unknown }[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      const request = z
        .object({ model: z.string(), provider: z.unknown().optional() })
        .parse(JSON.parse(init.body));
      requests.push(request);
      if (requests.length === 1)
        return Response.json(
          {
            error: {
              code: 403,
              message: "This model is not available in your region.",
            },
          },
          { status: 403 },
        );
      const { model } = request;
      const usage = {
        prompt_tokens: 10,
        completion_tokens: 3,
        total_tokens: 13,
        cost: 0.002,
      };
      const message = { role: "assistant", content: "Which tools?" };
      const choice = { index: 0, finish_reason: "stop" };
      if (kind === "chat") {
        const chunk = {
          id: "gen-1",
          model,
          choices: [{ ...choice, delta: message }],
          usage,
        };
        return new Response(
          `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        );
      }
      return Response.json({
        model,
        choices: [{ ...choice, message }],
        usage,
      });
    });
    const model =
      kind === "research"
        ? await getResearchModel("low")
        : await getAgentModel();
    if (!model) throw new Error("Missing agent model");
    const options = {
      model,
      prompt: "Suggest a question",
      maxRetries: 0,
      ...(kind === "suggestion" && {
        providerOptions: { openrouter: { reasoning: { effort: "low" } } },
        maxOutputTokens: 384,
      }),
    };
    const result =
      kind === "chat" ? streamText(options) : await generateText(options);
    expect(await result.text).toBe("Which tools?");
    expect(requests).toEqual([
      { model: "~openai/gpt-luna-latest" },
      {
        model: "deepseek/deepseek-v4.1-flash-1214",
        provider: {
          data_collection: "deny",
          zdr: true,
          require_parameters: true,
          max_price: { prompt: 0.1, completion: 0.5 },
        },
      },
    ]);
    expect(await requireOpenRouterCostUsd(await result.providerMetadata)).toBe(
      0.002,
    );
  },
);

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
  beforeEach(() => {
    vi.mocked(getOptionalEnvValue).mockImplementation(async (key) =>
      key === "OPENROUTER_BASE_URL" ? "https://custom.example/v1" : "custom",
    );
  });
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

it("reconciles a cancelled hosted stream against its own generation", async () => {
  vi.mocked(isHostedServerAuthMode).mockResolvedValue(true);
  const request = vi.fn(async (url: URL) =>
    Response.json({
      data: { id: url.searchParams.get("id"), total_cost: 0.002 },
    }),
  );
  vi.stubGlobal("fetch", request);
  await expect(interruptedGenerationCost("gen-123")).resolves.toBe(0.002);
});
