import {
  ConfigurationError,
  integrationFetch,
  integrationStatus,
} from "@every-app/sdk/server";
import { isEveryAppAuthMode } from "@/lib/auth-mode";
import { gatewayCallFor } from "@/server/lib/gateway-attribution";
import { getOptionalEnvValue, getWorkersEnv } from "@/server/lib/runtime-env";

/**
 * PostHog through the Every App gateway (AUTH_MODE=everyapp): the gateway
 * holds one PostHog personal API key for every app (the `posthog`
 * capability, POSTHOG_PERSONAL_API_KEY) and puts it on each call, so OpenSEO
 * stores none. The gateway reaches PostHog Cloud only (us.posthog.com and
 * eu.posthog.com), and the key works in the one region it was made in.
 */
const GATEWAY_POSTHOG_PROVIDER = "posthog";

/** Whether the gateway holds the PostHog key, instead of each project. */
export async function posthogKeyOnGateway(): Promise<boolean> {
  return isEveryAppAuthMode(await getOptionalEnvValue("AUTH_MODE"));
}

async function gatewayEnv(): Promise<object> {
  return (await getWorkersEnv()) ?? {};
}

/** Whether the gateway holds a PostHog key OpenSEO may use. Never calls PostHog. */
export async function gatewayPosthogReady(): Promise<boolean> {
  try {
    const status = await integrationStatus({
      env: await gatewayEnv(),
      provider: GATEWAY_POSTHOG_PROVIDER,
      for: gatewayCallFor(),
    });
    return status.ready;
  } catch (error) {
    // No gateway binding: local dev without POSTHOG_PERSONAL_API_KEY.
    if (error instanceof ConfigurationError) return false;
    throw error;
  }
}

/**
 * A fetch that reaches PostHog Cloud with the gateway's key on it. Send
 * PostHog's real URLs and no Authorization header.
 */
export async function getGatewayPosthogFetch(): Promise<typeof fetch> {
  return integrationFetch({
    env: await gatewayEnv(),
    provider: GATEWAY_POSTHOG_PROVIDER,
    for: gatewayCallFor(),
  });
}
