import {
  ConfigurationError,
  integrationFetch,
  integrationStatus,
} from "@every-app/sdk/server";
import { isEveryAppAuthMode } from "@/lib/auth-mode";
import { gatewayCallFor } from "@/server/lib/gateway-attribution";
import { getOptionalEnvValue, getWorkersEnv } from "@/server/lib/runtime-env";
import type { ApiKeyAnalyticsProvider } from "@/shared/analytics";

/**
 * API-key analytics providers through the Every App gateway
 * (AUTH_MODE=everyapp): the gateway holds one key per provider for every app
 * and puts it on each call, so OpenSEO stores none. Each provider's gateway
 * capability has the provider's own id (`posthog`, `umami`), declared in
 * everyapp.config.ts.
 */

/** Whether the gateway holds the analytics keys, instead of each project. */
export async function analyticsKeyOnGateway(): Promise<boolean> {
  return isEveryAppAuthMode(await getOptionalEnvValue("AUTH_MODE"));
}

async function gatewayEnv(): Promise<object> {
  return (await getWorkersEnv()) ?? {};
}

/** Whether the gateway holds a key for `provider` OpenSEO may use. Never calls the provider. */
export async function gatewayAnalyticsReady(
  provider: ApiKeyAnalyticsProvider,
): Promise<boolean> {
  try {
    const status = await integrationStatus({
      env: await gatewayEnv(),
      provider,
      for: gatewayCallFor(),
    });
    return status.ready;
  } catch (error) {
    // No gateway binding: local dev without the provider's key.
    if (error instanceof ConfigurationError) return false;
    throw error;
  }
}

/**
 * A fetch that reaches `provider` with the gateway's key on it. Send the
 * provider's real URLs and no Authorization header.
 */
export async function getGatewayAnalyticsFetch(
  provider: ApiKeyAnalyticsProvider,
): Promise<typeof fetch> {
  return integrationFetch({
    env: await gatewayEnv(),
    provider,
    for: gatewayCallFor(),
  });
}
