import { AppError } from "@/server/lib/errors";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { FeatureFlag, isFeatureFlagOn } from "@/server/lib/featureFlags";
import { agentEnabled, type AgentOwner } from "@/server/features/agent/access";
import {
  WebsiteConnectionStatus,
  type WebsiteProvider,
} from "@/shared/websites";
import {
  WebsiteConnectionRepository,
  type WebsiteConnection,
} from "./WebsiteConnectionRepository";
import { withWebsiteClient } from "./websiteClient";
import { revokeGrant } from "./revokeGrant";
import { WEBSITE_ADAPTERS } from "./websiteAdapters";

/** Only the in-app agent uses these connections, so it has to be on too. */
async function isEnabled(owner: AgentOwner) {
  if (!(await isHostedServerAuthMode())) return false;
  const { userId, organizationId, projectId } = owner;
  return (
    (await isFeatureFlagOn(FeatureFlag.WebsiteManagement, {
      userId,
      organizationId,
      projectId,
    })) && agentEnabled(owner)
  );
}

async function requireEnabled(owner: AgentOwner) {
  if (!(await isEnabled(owner))) throw new AppError("NOT_FOUND");
}

function statusOf(connection: WebsiteConnection) {
  if (!connection.encryptedGrant) return WebsiteConnectionStatus.NeedsSignIn;
  return connection.siteId
    ? WebsiteConnectionStatus.Connected
    : WebsiteConnectionStatus.NeedsSite;
}

/** The member's own connections, or null while the feature is off for them. */
async function list(owner: AgentOwner) {
  if (!(await isEnabled(owner))) return null;
  return (await WebsiteConnectionRepository.list(owner)).map((connection) => ({
    provider: connection.provider,
    status: statusOf(connection),
    siteId: connection.siteId,
    siteName: connection.siteName,
    siteUrl: connection.siteUrl,
  }));
}

async function requireConnection(owner: AgentOwner, provider: WebsiteProvider) {
  await requireEnabled(owner);
  const connection = await WebsiteConnectionRepository.get(owner, provider);
  if (!connection) throw new AppError("NOT_FOUND");
  return connection;
}

async function listSites(owner: AgentOwner, provider: WebsiteProvider) {
  return withWebsiteClient(
    await requireConnection(owner, provider),
    WEBSITE_ADAPTERS[provider].listSites,
  );
}

async function chooseSite(
  owner: AgentOwner,
  provider: WebsiteProvider,
  siteId: string,
) {
  // Only a site this sign-in can reach, named by the provider.
  const site = (await listSites(owner, provider)).find(
    (candidate) => candidate.id === siteId,
  );
  if (!site || site.problem) throw new AppError("NOT_FOUND");
  await WebsiteConnectionRepository.setSite(owner, provider, site);
}

async function disconnect(owner: AgentOwner, provider: WebsiteProvider) {
  const connection = await requireConnection(owner, provider);
  await WebsiteConnectionRepository.remove(owner, provider);
  await revokeGrant(connection);
}

export const WebsiteConnectionService = {
  isEnabled,
  requireEnabled,
  list,
  listSites,
  chooseSite,
  disconnect,
};
