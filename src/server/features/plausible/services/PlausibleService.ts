// oxlint-disable-next-line import/no-cycle -- existing cycle; untangle separately
import { AnalyticsConnectionService } from "@/server/features/analytics/services/AnalyticsConnectionService";
import { setupProblem } from "@/server/features/analytics/apiKeyProviderErrors";
import { dateInTimeZone } from "@/server/features/analytics/analyticsDates";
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
  createPlausibleClient,
  normalizePlausibleHost,
} from "@/server/lib/plausibleClient";
import {
  AnalyticsProvider,
  type AnalyticsSetupProblem,
} from "@/shared/analytics";

/** The key is null behind an Every App gateway, which holds its own. */
type Credentials = { host: string; apiKey: string | null };

async function gatewayAuth(): Promise<AnalyticsKeyAuth> {
  return {
    gatewayFetch: await getGatewayAnalyticsFetch(AnalyticsProvider.Plausible),
  };
}

/** A client for the project's saved connection, its key decrypted in memory. */
async function clientFor(connection: AnalyticsKeyConnection) {
  if (await analyticsKeyOnGateway()) {
    return createPlausibleClient({
      host: connection.host,
      auth: await gatewayAuth(),
    });
  }
  if (!connection.encryptedApiKey) {
    throw new Error(`Plausible connection ${connection.id} has no API key.`);
  }
  const apiKey = await decryptApiKey(connection.encryptedApiKey);
  return createPlausibleClient({ host: connection.host, auth: { apiKey } });
}

/**
 * The host and auth an entered address and key mean on this install. Behind
 * an Every App gateway the gateway's key is used, and it reaches Plausible
 * Cloud or the Community Edition host the gateway names; elsewhere the key is
 * required.
 */
async function resolveCredentials(
  credentials: Credentials,
): Promise<{ host: string; auth: AnalyticsKeyAuth }> {
  const host = await normalizePlausibleHost(credentials.host);
  if (await analyticsKeyOnGateway()) return { host, auth: await gatewayAuth() };
  if (!credentials.apiKey) {
    throw new AppError("VALIDATION_ERROR", "Enter a Plausible Stats API key.");
  }
  return { host, auth: { apiKey: credentials.apiKey } };
}

type ConnectResult =
  | { ok: true; connection: AnalyticsKeyConnection }
  | { ok: false; problem: AnalyticsSetupProblem };

/**
 * Saves the project's Plausible site. Plausible's Stats API names a site by
 * its domain and doesn't list sites on Community Edition, so the member types
 * the domain; the time zone is the site's in Plausible, which the member
 * confirms, since the Stats API doesn't return it.
 */
async function connect(
  input: Credentials & {
    projectId: string;
    organizationId: string;
    userId: string;
    siteDomain: string;
    timeZone: string;
  },
): Promise<ConnectResult> {
  const onGateway = await analyticsKeyOnGateway();
  // Fails before any Plausible call when this install can't save the key.
  const encrypted =
    onGateway || !input.apiKey ? null : await encryptApiKey(input.apiKey);
  let host: string;
  try {
    const resolved = await resolveCredentials(input);
    host = resolved.host;
    // A one-day query proves the key can read the site's stats.
    const today = dateInTimeZone(new Date(), input.timeZone);
    await createPlausibleClient(resolved).query(input.siteDomain, {
      metrics: ["visitors"],
      dateRange: { startDate: today, endDate: today },
    });
  } catch (error) {
    return { ok: false, problem: setupProblem(error) };
  }
  const connection = await AnalyticsKeyConnectionRepository.upsert({
    projectId: input.projectId,
    organizationId: input.organizationId,
    provider: AnalyticsProvider.Plausible,
    host,
    encryptedApiKey: encrypted?.encryptedApiKey ?? null,
    apiKeyHint: encrypted?.apiKeyHint ?? null,
    siteId: input.siteDomain,
    siteName: input.siteDomain,
    timeZone: input.timeZone,
    connectedByUserId: input.userId,
  });
  await AnalyticsConnectionService.setActiveProvider(
    input.projectId,
    AnalyticsProvider.Plausible,
  );
  return { ok: true, connection };
}

async function disconnect(projectId: string): Promise<void> {
  await AnalyticsKeyConnectionRepository.deleteByProjectId(
    projectId,
    AnalyticsProvider.Plausible,
  );
}

/** The project's saved Plausible connection, if any. */
async function getConnection(projectId: string) {
  return AnalyticsKeyConnectionRepository.getByProjectId(
    projectId,
    AnalyticsProvider.Plausible,
  );
}

export const PlausibleService = {
  getConnection,
  clientFor,
  connect,
  disconnect,
};
