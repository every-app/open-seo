import { ConfigurationError, createGatewayFetch } from "@every-app/sdk/server";
import {
  createOpenRouter,
  type LanguageModelV4,
} from "@openrouter/ai-sdk-provider";
import { APICallError, wrapLanguageModel } from "ai";
import { z } from "zod";
import { gatewayCallFor } from "@/server/lib/gateway-attribution";
import {
  getOptionalEnvValue,
  getRequiredEnvValue,
  isEveryAppServerAuthMode,
  getWorkersEnv,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";

const GPT_LUNA = "~openai/gpt-luna-latest";
const GEMINI_FLASH = "~google/gemini-flash-latest";

// The gateway holds the key. Its binding handles this URL without resolving
// the placeholder host.
const GATEWAY_BASE_URL =
  "https://every-app-gateway.invalid/api/ai/openrouter/api/v1";

export async function getOpenRouterProvider() {
  if (await isEveryAppServerAuthMode()) {
    try {
      return createOpenRouter({
        apiKey: "gateway-managed",
        baseURL: GATEWAY_BASE_URL,
        fetch: createGatewayFetch({
          env: (await getWorkersEnv()) ?? {},
          for: gatewayCallFor(),
        }),
      });
    } catch (error) {
      // A missing binding is a setup issue. Attribution errors must surface.
      if (error instanceof ConfigurationError) return null;
      throw error;
    }
  }
  const apiKey = await getOptionalEnvValue("OPENROUTER_API_KEY");
  if (!apiKey) return null;
  return createOpenRouter({
    apiKey,
    baseURL: await getOptionalEnvValue("OPENROUTER_BASE_URL"),
  });
}

export async function getAgentModel() {
  const provider = await getOpenRouterProvider();
  if (!provider) return null;
  const configured =
    (await getOptionalEnvValue("AGENT_MODEL")) ??
    (await getOptionalEnvValue("OPENROUTER_MODEL"));
  const chat = (id: string) => provider.chat(id, { usage: { include: true } });
  return configured ? chat(configured) : defaultModel(chat);
}

export async function getResearchModel(
  reasoningEffort: "high" | "low",
): Promise<LanguageModelV4> {
  const openrouter = await getOpenRouterProvider();
  if (!openrouter) {
    throw new Error(
      "Missing required environment variable: OPENROUTER_API_KEY",
    );
  }
  const configured = await getOptionalEnvValue("OPENROUTER_MODEL");
  // Include usage so hosted billing can settle the actual cost of each response.
  const settings = {
    usage: { include: true },
    extraBody: { reasoning: { effort: reasoningEffort } },
  };
  if (configured) return openrouter(configured, settings);
  return defaultModel((id) => openrouter(id, settings));
}

async function defaultModel(create: (id: string) => LanguageModelV4) {
  const luna = create(GPT_LUNA);
  if (!(await isHostedServerAuthMode())) return luna;

  function regionalFallback(error: unknown) {
    if (
      !APICallError.isInstance(error) ||
      error.message !== "This model is not available in your region."
    )
      throw error;
    console.warn("Luna unavailable in region, trying Gemini Flash");
    return create(GEMINI_FLASH);
  }

  // Retry only the rejected request, never a stream that already started.
  return wrapLanguageModel({
    model: luna,
    middleware: {
      specificationVersion: "v4",
      async wrapGenerate({ doGenerate, params }) {
        try {
          return await doGenerate();
        } catch (error) {
          return regionalFallback(error).doGenerate(params);
        }
      },
      async wrapStream({ doStream, params }) {
        try {
          return await doStream();
        } catch (error) {
          return regionalFallback(error).doStream(params);
        }
      },
    },
  });
}

const openRouterUsageSchema = z.object({
  openrouter: z.object({ usage: z.object({ cost: z.number() }) }),
});

/**
 * The cost hosted billing settles, so hosted fails closed when it is missing.
 * Off hosted nothing is billed, and a self-host's own OPENROUTER_BASE_URL
 * provider may report no cost at all.
 */
export async function requireOpenRouterCostUsd(
  providerMetadata: unknown,
): Promise<number> {
  const parsed = openRouterUsageSchema.safeParse(providerMetadata);
  if (parsed.success) return parsed.data.openrouter.usage.cost;
  if (await isHostedServerAuthMode()) throw parsed.error;
  return 0;
}

// Cancelled streams can end before the final usage chunk. Fetch the
// provider's receipt for this generation only. Never estimate the charge.
export async function interruptedGenerationCost(id: string): Promise<number> {
  if (!(await isHostedServerAuthMode())) return 0;
  const key = await getRequiredEnvValue("OPENROUTER_API_KEY");
  const base =
    (await getOptionalEnvValue("OPENROUTER_BASE_URL")) ??
    "https://openrouter.ai/api/v1";
  const url = new URL(base.replace(/\/$/, "") + "/generation");
  url.searchParams.set("id", id);
  const read = () =>
    fetch(url, {
      headers: { Authorization: "Bearer " + key },
      signal: AbortSignal.timeout(5000),
    });
  let response = await read();
  if (response.status === 404) {
    // The generation may take a moment to appear after cancellation.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    response = await read();
  }
  if (!response.ok)
    throw new Error("Could not reconcile interrupted generation");
  const receipt = z
    .object({
      data: z.object({
        id: z.literal(id),
        total_cost: z.number().nonnegative(),
      }),
    })
    .parse(await response.json());
  return receipt.data.total_cost;
}
