// oxlint-disable-next-line import/no-cycle -- existing cycle; untangle separately
import { AnalyticsConnectionService } from "@/server/features/analytics/services/AnalyticsConnectionService";
import { setupProblem } from "@/server/features/analytics/apiKeyProviderErrors";
import {
  analyticsKeyOnGateway,
  getGatewayAnalyticsFetch,
} from "@/server/features/analytics/gatewayAnalytics";
import {
  AnalyticsKeyConnectionRepository,
  type AnalyticsKeyConnection,
} from "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository";
import { AppError } from "@/server/lib/errors";
import type { AnalyticsKeyAuth } from "@/server/lib/analyticsKeyRequest";
import { decryptApiKey, encryptApiKey } from "@/server/lib/apiKeyEncryption";
import {
  createUmamiClient,
  normalizeUmamiHost,
  type UmamiWebsite,
} from "@/server/lib/umamiClient";
import {
  AnalyticsProvider,
  type AnalyticsSetupProblem,
} from "@/shared/analytics";

/** The key is null behind an Every App gateway, which holds its own. */
type Credentials = { host: string; apiKey: string | null };

async function gatewayAuth(): Promise<AnalyticsKeyAuth> {
  return {
    gatewayFetch: await getGatewayAnalyticsFetch(AnalyticsProvider.Umami),
  };
}

/** A client for the project's saved connection, its key decrypted in memory. */
async function clientFor(connection: AnalyticsKeyConnection) {
  if (await analyticsKeyOnGateway()) {
    return createUmamiClient({
      host: connection.host,
      auth: await gatewayAuth(),
    });
  }
  if (!connection.encryptedApiKey) {
    throw new Error(`Umami connection ${connection.id} has no API key.`);
  }
  const apiKey = await decryptApiKey(connection.encryptedApiKey);
  return createUmamiClient({ host: connection.host, auth: { apiKey } });
}

/**
 * The host and auth an entered address and key mean on this install. Behind
 * an Every App gateway the gateway's key is used, and it reaches Umami Cloud
 * or the self-hosted host the gateway names; elsewhere the key is required.
 */
async function resolveCredentials(
  credentials: Credentials,
): Promise<{ host: string; auth: AnalyticsKeyAuth }> {
  const host = await normalizeUmamiHost(credentials.host);
  if (await analyticsKeyOnGateway()) return { host, auth: await gatewayAuth() };
  if (!credentials.apiKey) {
    throw new AppError("VALIDATION_ERROR", "Enter an Umami API key.");
  }
  return { host, auth: { apiKey: credentials.apiKey } };
}

type WebsiteListResult =
  | { ok: true; host: string; websites: UmamiWebsite[] }
  | { ok: false; problem: AnalyticsSetupProblem };

/** The Umami websites an entered address and key can view. Nothing is saved. */
async function listWebsites(
  credentials: Credentials,
): Promise<WebsiteListResult> {
  try {
    const { host, auth } = await resolveCredentials(credentials);
    const websites = await createUmamiClient({ host, auth }).listWebsites();
    return { ok: true, host, websites };
  } catch (error) {
    return { ok: false, problem: setupProblem(error) };
  }
}

type ConnectResult =
  | { ok: true; connection: AnalyticsKeyConnection }
  | { ok: false; problem: AnalyticsSetupProblem };

/**
 * Saves the project's Umami website. Umami keeps no time zone for a website
 * and its own dashboard reads days in the viewer's, so the time zone is the
 * browser's of whoever connects.
 */
async function connect(
  input: Credentials & {
    projectId: string;
    organizationId: string;
    userId: string;
    websiteId: string;
    timeZone: string;
  },
): Promise<ConnectResult> {
  const onGateway = await analyticsKeyOnGateway();
  // Fails before any Umami call when this install can't save the key.
  const encrypted =
    onGateway || !input.apiKey ? null : await encryptApiKey(input.apiKey);
  let host: string;
  let website: UmamiWebsite;
  try {
    const resolved = await resolveCredentials(input);
    host = resolved.host;
    // Reading the website proves the key can view it, and so its stats.
    website = await createUmamiClient(resolved).getWebsite(input.websiteId);
  } catch (error) {
    return { ok: false, problem: setupProblem(error) };
  }
  const connection = await AnalyticsKeyConnectionRepository.upsert({
    projectId: input.projectId,
    organizationId: input.organizationId,
    provider: AnalyticsProvider.Umami,
    host,
    encryptedApiKey: encrypted?.encryptedApiKey ?? null,
    apiKeyHint: encrypted?.apiKeyHint ?? null,
    siteId: website.id,
    siteName: website.name,
    timeZone: input.timeZone,
    connectedByUserId: input.userId,
  });
  await AnalyticsConnectionService.setActiveProvider(
    input.projectId,
    AnalyticsProvider.Umami,
  );
  return { ok: true, connection };
}

async function disconnect(projectId: string): Promise<void> {
  await AnalyticsKeyConnectionRepository.deleteByProjectId(
    projectId,
    AnalyticsProvider.Umami,
  );
}

/** The project's saved Umami connection, if any. */
async function getConnection(projectId: string) {
  return AnalyticsKeyConnectionRepository.getByProjectId(
    projectId,
    AnalyticsProvider.Umami,
  );
}

export const UmamiService = {
  getConnection,
  clientFor,
  listWebsites,
  connect,
  disconnect,
};
