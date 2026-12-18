import { ConfigurationError, createGatewayFetch } from "@every-app/sdk/server";
import {
  createOpenRouter,
  type LanguageModelV4,
} from "@openrouter/ai-sdk-provider";
import { z } from "zod";
import { gatewayCallFor } from "@/server/lib/gateway-attribution";
import {
  getOptionalEnvValue,
  getRequiredEnvValue,
  isEveryAppServerAuthMode,
  getWorkersEnv,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";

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
  const id =
    (await getOptionalEnvValue("AGENT_MODEL")) ??
    (await getOptionalEnvValue("OPENROUTER_MODEL")) ??
    "openai/gpt-6-luna";
  return provider.chat(id, { usage: { include: true } });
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
  const model =
    (await getOptionalEnvValue("OPENROUTER_MODEL")) ?? "openai/gpt-5.6-luna";
  // Include usage so hosted billing can settle the actual cost of each response.
  return openrouter(model, {
    usage: { include: true },
    extraBody: { reasoning: { effort: reasoningEffort } },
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
