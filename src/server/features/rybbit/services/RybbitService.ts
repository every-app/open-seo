import {
  dateInTimeZone,
  shiftDate,
} from "@/server/features/analytics/analyticsDates";
// oxlint-disable-next-line import/no-cycle -- existing cycle; untangle separately
import { AnalyticsConnectionService } from "@/server/features/analytics/services/AnalyticsConnectionService";
import { setupProblem } from "@/server/features/analytics/apiKeyProviderErrors";
import { analyticsKeyOnGateway } from "@/server/features/analytics/gatewayAnalytics";
import {
  AnalyticsKeyConnectionRepository,
  type AnalyticsKeyConnection,
} from "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository";
import { decryptApiKey, encryptApiKey } from "@/server/lib/apiKeyEncryption";
import { AppError } from "@/server/lib/errors";
import {
  createRybbitClient,
  normalizeRybbitHost,
  type RybbitSite,
} from "@/server/lib/rybbitClient";
import { AnalyticsProvider, AnalyticsSetupProblem } from "@/shared/analytics";

type Credentials = { host: string; apiKey: string };

/** A client for the project's saved connection, its key decrypted in memory. */
async function clientFor(connection: AnalyticsKeyConnection) {
  if (!connection.encryptedApiKey) {
    throw new Error(`Rybbit connection ${connection.id} has no API key.`);
  }
  const apiKey = await decryptApiKey(connection.encryptedApiKey);
  return createRybbitClient({ host: connection.host, apiKey });
}

/**
 * Behind an Every App gateway OpenSEO stores no provider keys, and the gateway
 * has no Rybbit provider to hold one.
 */
async function requireProjectKeys(): Promise<void> {
  if (await analyticsKeyOnGateway()) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Rybbit can't be connected on an Every App gateway yet.",
    );
  }
}

type SiteListResult =
  | { ok: true; host: string; sites: RybbitSite[] }
  | { ok: false; problem: AnalyticsSetupProblem };

/** The Rybbit sites an entered address and key can read. Nothing is saved. */
async function listSites(credentials: Credentials): Promise<SiteListResult> {
  await requireProjectKeys();
  try {
    const host = await normalizeRybbitHost(credentials.host);
    const sites = await createRybbitClient({
      host,
      apiKey: credentials.apiKey,
    }).listSites();
    return { ok: true, host, sites };
  } catch (error) {
    return { ok: false, problem: setupProblem(error) };
  }
}

type ConnectResult =
  | { ok: true; connection: AnalyticsKeyConnection }
  | { ok: false; problem: AnalyticsSetupProblem };

/**
 * Saves the project's Rybbit site. Rybbit keeps no time zone for a site and
 * its own dashboard reads days in the viewer's, so the time zone is the
 * browser's of whoever connects.
 */
async function connect(
  input: Credentials & {
    projectId: string;
    organizationId: string;
    userId: string;
    siteId: string;
    timeZone: string;
  },
): Promise<ConnectResult> {
  await requireProjectKeys();
  // Fails before any Rybbit call when this install can't save the key.
  const encrypted = await encryptApiKey(input.apiKey);
  let host: string;
  let site: RybbitSite | undefined;
  try {
    host = await normalizeRybbitHost(input.host);
    const client = createRybbitClient({ host, apiKey: input.apiKey });
    site = (await client.listSites()).find(({ id }) => id === input.siteId);
    if (!site)
      return { ok: false, problem: AnalyticsSetupProblem.SiteNotFound };
    // Any key can list its sites; only one with the analytics:read scope can
    // read a day of this one.
    const yesterday = shiftDate(dateInTimeZone(new Date(), input.timeZone), -1);
    await client.overview(site.id, {
      range: {
        startDate: yesterday,
        endDate: yesterday,
        timeZone: input.timeZone,
      },
    });
  } catch (error) {
    return { ok: false, problem: setupProblem(error) };
  }
  const connection = await AnalyticsKeyConnectionRepository.upsert({
    projectId: input.projectId,
    organizationId: input.organizationId,
    provider: AnalyticsProvider.Rybbit,
    host,
    encryptedApiKey: encrypted.encryptedApiKey,
    apiKeyHint: encrypted.apiKeyHint,
    siteId: site.id,
    siteName: site.name,
    timeZone: input.timeZone,
    connectedByUserId: input.userId,
  });
  await AnalyticsConnectionService.setActiveProvider(
    input.projectId,
    AnalyticsProvider.Rybbit,
  );
  return { ok: true, connection };
}

async function disconnect(projectId: string): Promise<void> {
  await AnalyticsKeyConnectionRepository.deleteByProjectId(
    projectId,
    AnalyticsProvider.Rybbit,
  );
}

/** The project's saved Rybbit connection, if any. */
async function getConnection(projectId: string) {
  return AnalyticsKeyConnectionRepository.getByProjectId(
    projectId,
    AnalyticsProvider.Rybbit,
  );
}

export const RybbitService = {
  getConnection,
  clientFor,
  listSites,
  connect,
  disconnect,
};
