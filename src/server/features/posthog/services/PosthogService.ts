// oxlint-disable-next-line import/no-cycle -- existing cycle; untangle separately
import { AnalyticsConnectionService } from "@/server/features/analytics/services/AnalyticsConnectionService";
import { setupProblem } from "@/server/features/analytics/apiKeyProviderErrors";
import {
  AnalyticsKeyConnectionRepository,
  type AnalyticsKeyConnection,
} from "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository";
import { AppError } from "@/server/lib/errors";
import type { AnalyticsKeyAuth } from "@/server/lib/analyticsKeyRequest";
import { decryptApiKey, encryptApiKey } from "@/server/lib/apiKeyEncryption";
import {
  analyticsKeyOnGateway,
  getGatewayAnalyticsFetch,
} from "@/server/features/analytics/gatewayAnalytics";
import {
  createPosthogClient,
  isPosthogCloudHost,
  normalizePosthogHost,
  type PosthogProject,
} from "@/server/lib/posthogClient";
import { SelfHostedUnavailableError } from "@/server/lib/analyticsApiErrors";
import {
  AnalyticsProvider,
  type AnalyticsSetupProblem,
} from "@/shared/analytics";

/** The key is null behind an Every App gateway, which holds its own. */
type Credentials = { host: string; apiKey: string | null };

/** A client for the project's saved connection, its key decrypted in memory. */
async function clientFor(connection: AnalyticsKeyConnection) {
  if (await analyticsKeyOnGateway()) {
    return createPosthogClient({
      host: connection.host,
      auth: {
        gatewayFetch: await getGatewayAnalyticsFetch(AnalyticsProvider.PostHog),
      },
    });
  }
  if (!connection.encryptedApiKey) {
    throw new Error(`PostHog connection ${connection.id} has no API key.`);
  }
  const apiKey = await decryptApiKey(connection.encryptedApiKey);
  return createPosthogClient({ host: connection.host, auth: { apiKey } });
}

/**
 * The host and auth an entered address and key mean on this install. Behind
 * an Every App gateway the gateway's key is used and only PostHog Cloud is
 * reachable; elsewhere the key is required.
 */
async function resolveCredentials(
  credentials: Credentials,
): Promise<{ host: string; auth: AnalyticsKeyAuth }> {
  if (await analyticsKeyOnGateway()) {
    const host = credentials.host.trim().replace(/\/+$/, "");
    if (!isPosthogCloudHost(host))
      throw new SelfHostedUnavailableError("PostHog");
    return {
      host,
      auth: {
        gatewayFetch: await getGatewayAnalyticsFetch(AnalyticsProvider.PostHog),
      },
    };
  }
  if (!credentials.apiKey) {
    throw new AppError("VALIDATION_ERROR", "Enter a PostHog personal API key.");
  }
  return {
    host: await normalizePosthogHost(credentials.host),
    auth: { apiKey: credentials.apiKey },
  };
}

type ProjectListResult =
  | { ok: true; host: string; projects: PosthogProject[] }
  | { ok: false; problem: AnalyticsSetupProblem };

/** The PostHog projects an entered address and key can read. Nothing is saved. */
async function listProjects(
  credentials: Credentials,
): Promise<ProjectListResult> {
  try {
    const { host, auth } = await resolveCredentials(credentials);
    const projects = await createPosthogClient({ host, auth }).listProjects();
    return { ok: true, host, projects };
  } catch (error) {
    return { ok: false, problem: setupProblem(error) };
  }
}

type ConnectResult =
  | { ok: true; connection: AnalyticsKeyConnection }
  | { ok: false; problem: AnalyticsSetupProblem };

async function connect(
  input: Credentials & {
    projectId: string;
    organizationId: string;
    userId: string;
    posthogProjectId: string;
  },
): Promise<ConnectResult> {
  const onGateway = await analyticsKeyOnGateway();
  // Fails before any PostHog call when this install can't save the key.
  const encrypted =
    onGateway || !input.apiKey ? null : await encryptApiKey(input.apiKey);
  let host: string;
  let posthogProject: Awaited<
    ReturnType<ReturnType<typeof createPosthogClient>["getProject"]>
  >;
  try {
    const resolved = await resolveCredentials(input);
    host = resolved.host;
    const client = createPosthogClient(resolved);
    // Reading the project proves the key can see it and gives its time zone;
    // a trivial query proves it can run the reports.
    posthogProject = await client.getProject(input.posthogProjectId);
    await client.query(input.posthogProjectId, "SELECT 1");
  } catch (error) {
    return { ok: false, problem: setupProblem(error) };
  }
  const connection = await AnalyticsKeyConnectionRepository.upsert({
    projectId: input.projectId,
    organizationId: input.organizationId,
    provider: AnalyticsProvider.PostHog,
    host,
    encryptedApiKey: encrypted?.encryptedApiKey ?? null,
    apiKeyHint: encrypted?.apiKeyHint ?? null,
    siteId: String(posthogProject.id),
    siteName: posthogProject.name,
    timeZone: posthogProject.timezone,
    connectedByUserId: input.userId,
  });
  await AnalyticsConnectionService.setActiveProvider(
    input.projectId,
    AnalyticsProvider.PostHog,
  );
  return { ok: true, connection };
}

async function disconnect(projectId: string): Promise<void> {
  await AnalyticsKeyConnectionRepository.deleteByProjectId(
    projectId,
    AnalyticsProvider.PostHog,
  );
}

/** The project's saved PostHog connection, if any. */
async function getConnection(projectId: string) {
  return AnalyticsKeyConnectionRepository.getByProjectId(
    projectId,
    AnalyticsProvider.PostHog,
  );
}

export const PosthogService = {
  getConnection,
  clientFor,
  listProjects,
  connect,
  disconnect,
};
