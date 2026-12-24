// oxlint-disable-next-line import/no-cycle -- existing cycle; untangle separately
import { ANALYTICS_PROVIDER_ADAPTERS } from "@/server/features/analytics/analyticsProviderAdapters";
import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import {
  ANALYTICS_PROVIDER_ORDER,
  type AnalyticsProvider,
} from "@/shared/analytics";

/**
 * A project can connect several analytics providers and reads one of them:
 * the active one, which the dashboard card and the agent tools use. Each
 * provider keeps its own connection (an OAuth grant for GA4, an API key for
 * the others), read through its adapter.
 */
type ProjectAnalytics = {
  provider: AnalyticsProvider;
  siteName: string;
  timeZone: string;
};

/** The project's connected providers, in the order they are offered. */
async function connectedAnalytics(
  projectId: string,
): Promise<ProjectAnalytics[]> {
  const connections = await Promise.all(
    ANALYTICS_PROVIDER_ORDER.map(async (provider) => {
      const connection =
        await ANALYTICS_PROVIDER_ADAPTERS[provider].getConnection(projectId);
      return connection ? { provider, ...connection } : null;
    }),
  );
  return connections.filter((connection) => connection !== null);
}

/**
 * The project's active analytics source: the provider chosen for it while it
 * is connected, else the first connected one, so disconnecting the active
 * provider hands over to another instead of leaving the project without one.
 */
async function getProjectAnalytics(
  projectId: string,
): Promise<ProjectAnalytics | null> {
  return (await listProjectAnalytics(projectId)).active;
}

/** Every connected provider, and which one is active. */
async function listProjectAnalytics(projectId: string) {
  const [chosen, connected] = await Promise.all([
    ProjectRepository.getAnalyticsProvider(projectId),
    connectedAnalytics(projectId),
  ]);
  return {
    active:
      connected.find((analytics) => analytics.provider === chosen) ??
      connected[0] ??
      null,
    connected,
  };
}

/** Makes `provider` the project's active analytics source. */
async function setActiveProvider(
  projectId: string,
  provider: AnalyticsProvider,
): Promise<void> {
  await ProjectRepository.setAnalyticsProvider(projectId, provider);
}

export const AnalyticsConnectionService = {
  getProjectAnalytics,
  listProjectAnalytics,
  setActiveProvider,
};
