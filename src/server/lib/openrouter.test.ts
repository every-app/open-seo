import { generateText, streamText } from "ai";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
  getOptionalEnvValue: vi.fn(),
  getRequiredEnvValue: vi.fn(async () => "test"),
}));

// A self-host's OPENROUTER_BASE_URL server reports token usage but no cost.
const noCost = { openrouter: { usage: { promptTokens: 10 } } };

// Stubs an OpenAI-compatible model server and records what each request
// asked for. The reply is a plain chat completion with no cost, like a
// local server's.
function stubModelServer() {
  const requests: {
    url: string;
    body: { model: string };
    authorization?: string;
  }[] = [];
  vi.stubGlobal(
    "fetch",
    async (url: string, init: { body: string; headers?: Headers }) => {
      const body = z.object({ model: z.string() }).parse(JSON.parse(init.body));
      requests.push({
        url,
        body,
        authorization:
          new Headers(init.headers).get("Authorization") ?? undefined,
      });
      return Response.json({
        model: body.model,
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: { role: "assistant", content: "Which tools?" },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 },
      });
    },
  );
  return requests;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  vi.mocked(isHostedServerAuthMode).mockResolvedValue(false);
  vi.mocked(getOptionalEnvValue).mockImplementation(async (name) =>
    name === "OPENROUTER_API_KEY" ? "test" : undefined,
  );
});

it("defaults agent chat and suggested questions to the latest GPT Luna", async () => {
  expect((await getAgentModel())?.modelId).toBe("~openai/gpt-luna-latest");
});

it("runs on a keyless OpenAI-compatible server", async () => {
  vi.mocked(getOptionalEnvValue).mockImplementation(async (name) => {
    if (name === "OPENROUTER_BASE_URL") return "http://localhost:11434/v1";
    if (name === "OPENROUTER_MODEL") return "llama3.2";
    return undefined;
  });
  const requests = stubModelServer();
  const model = await getAgentModel();
  if (!model) throw new Error("Missing agent model");
  expect(model.modelId).toBe("llama3.2");
  const result = await generateText({ model, prompt: "Hi", maxRetries: 0 });
  expect(result.text).toBe("Which tools?");
  expect(requests).toEqual([
    {
      url: "http://localhost:11434/v1/chat/completions",
      body: { model: "llama3.2" },
      authorization: "Bearer not-needed",
    },
  ]);
});

it("sends the configured key to a server that checks one", async () => {
  vi.mocked(getOptionalEnvValue).mockImplementation(async (name) => {
    if (name === "OPENROUTER_BASE_URL") return "http://localhost:8000/v1";
    if (name === "OPENROUTER_API_KEY") return "vllm-key";
    if (name === "OPENROUTER_MODEL") return "meta-llama/Llama-3.2-1B";
    return undefined;
  });
  const requests = stubModelServer();
  const model = await getAgentModel();
  if (!model) throw new Error("Missing agent model");
  await generateText({ model, prompt: "Hi", maxRetries: 0 });
  expect(requests[0].authorization).toBe("Bearer vllm-key");
});

it("names the model to set when a custom server has none", async () => {
  vi.mocked(getOptionalEnvValue).mockImplementation(async (name) =>
    name === "OPENROUTER_BASE_URL" ? "http://localhost:11434/v1" : undefined,
  );
  await expect(getAgentModel()).rejects.toThrow(
    "OPENROUTER_BASE_URL is set, but chat has no model",
  );
  await expect(getResearchModel("low")).rejects.toThrow(
    "OPENROUTER_BASE_URL is set, but research has no model",
  );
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
