// oxlint-disable-next-line import/no-cycle -- same cycle as the other providers' connect services
import { AnalyticsConnectionService } from "@/server/features/analytics/services/AnalyticsConnectionService";
import { setupProblem } from "@/server/features/analytics/apiKeyProviderErrors";
import { analyticsKeyOnGateway } from "@/server/features/analytics/gatewayAnalytics";
import {
  AnalyticsKeyConnectionRepository,
  type AnalyticsKeyConnection,
} from "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository";
import { SelfHostedUnavailableError } from "@/server/lib/analyticsApiErrors";
import { decryptSecret, encryptApiKey } from "@/server/lib/apiKeyEncryption";
import {
  createMatomoClient,
  matomoTimeZone,
  normalizeMatomoHost,
  type MatomoSite,
} from "@/server/lib/matomoClient";
import {
  AnalyticsProvider,
  type AnalyticsSetupProblem,
} from "@/shared/analytics";

type Credentials = { host: string; tokenAuth: string };

/**
 * The Every App gateway holds no Matomo key, and Matomo needs the token in the
 * request body, so Matomo connects only where OpenSEO stores the token itself.
 */
async function requireOwnKeys() {
  if (await analyticsKeyOnGateway())
    throw new SelfHostedUnavailableError("Matomo");
}

/** A client for the project's saved connection, its token decrypted in memory. */
async function clientFor(connection: AnalyticsKeyConnection) {
  await requireOwnKeys();
  if (!connection.encryptedApiKey) {
    throw new Error(`Matomo connection ${connection.id} has no token.`);
  }
  const tokenAuth = await decryptSecret(connection.encryptedApiKey);
  return createMatomoClient({ host: connection.host, tokenAuth });
}

type SiteListResult =
  | { ok: true; host: string; sites: MatomoSite[] }
  | { ok: false; problem: AnalyticsSetupProblem };

/** The Matomo sites an entered address and token can view. Nothing is saved. */
async function listSites(credentials: Credentials): Promise<SiteListResult> {
  try {
    await requireOwnKeys();
    const { base } = await normalizeMatomoHost(credentials.host);
    const sites = await createMatomoClient({
      host: base,
      tokenAuth: credentials.tokenAuth,
    }).listSites();
    return { ok: true, host: base, sites };
  } catch (error) {
    return { ok: false, problem: setupProblem(error) };
  }
}

type ConnectResult =
  | { ok: true; connection: AnalyticsKeyConnection }
  | { ok: false; problem: AnalyticsSetupProblem };

/**
 * Saves the project's Matomo site. Matomo keeps a time zone per site and
 * archives its days in it; the browser's is used only when Matomo's isn't an
 * IANA name (an odd fixed offset).
 */
async function connect(
  input: Credentials & {
    projectId: string;
    organizationId: string;
    userId: string;
    siteId: string;
    browserTimeZone: string;
  },
): Promise<ConnectResult> {
  // Fails before any Matomo call when this install can't save the token.
  const encrypted = await encryptApiKey(input.tokenAuth);
  let host: string;
  let site: MatomoSite;
  try {
    await requireOwnKeys();
    host = (await normalizeMatomoHost(input.host)).base;
    // Reading the site proves the token can view it, and so its reports.
    site = await createMatomoClient({
      host,
      tokenAuth: input.tokenAuth,
    }).getSite(input.siteId);
  } catch (error) {
    return { ok: false, problem: setupProblem(error) };
  }
  const connection = await AnalyticsKeyConnectionRepository.upsert({
    projectId: input.projectId,
    organizationId: input.organizationId,
    provider: AnalyticsProvider.Matomo,
    host,
    encryptedApiKey: encrypted.encryptedApiKey,
    apiKeyHint: encrypted.apiKeyHint,
    siteId: site.idsite,
    siteName: site.name,
    timeZone: matomoTimeZone(site.timezone) ?? input.browserTimeZone,
    connectedByUserId: input.userId,
  });
  await AnalyticsConnectionService.setActiveProvider(
    input.projectId,
    AnalyticsProvider.Matomo,
  );
  return { ok: true, connection };
}

async function disconnect(projectId: string): Promise<void> {
  await AnalyticsKeyConnectionRepository.deleteByProjectId(
    projectId,
    AnalyticsProvider.Matomo,
  );
}

/** The project's saved Matomo connection, if any. */
async function getConnection(projectId: string) {
  return AnalyticsKeyConnectionRepository.getByProjectId(
    projectId,
    AnalyticsProvider.Matomo,
  );
}

export const MatomoService = {
  getConnection,
  clientFor,
  listSites,
  connect,
  disconnect,
};
