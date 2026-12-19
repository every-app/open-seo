import { generateText, streamText } from "ai";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import {
  getAgentModel,
  getResearchModel,
  interruptedGenerationCost,
  requireOpenRouterCostUsd,
} from "./openrouter";

vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: vi.fn(),
  isEveryAppServerAuthMode: async () => false,
  getOptionalEnvValue: async (name: string) =>
    name === "OPENROUTER_API_KEY" ? "test" : undefined,
  getRequiredEnvValue: vi.fn(async () => "test"),
}));

// A self-host's OPENROUTER_BASE_URL server reports token usage but no cost.
const noCost = { openrouter: { usage: { promptTokens: 10 } } };

afterEach(() => {
  vi.unstubAllGlobals();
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
    const models: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      const { model } = z
        .object({ model: z.string() })
        .parse(JSON.parse(init.body));
      models.push(model);
      if (models.length === 1)
        return Response.json(
          {
            error: {
              code: 403,
              message: "This model is not available in your region.",
            },
          },
          { status: 403 },
        );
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
    };
    const result =
      kind === "chat" ? streamText(options) : await generateText(options);
    expect(await result.text).toBe("Which tools?");
    expect(models).toEqual([
      "~openai/gpt-luna-latest",
      "~google/gemini-flash-latest",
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
