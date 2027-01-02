import { AnalyticsConnectionService } from "@/server/features/analytics/services/AnalyticsConnectionService";
import { setupProblem } from "@/server/features/analytics/apiKeyProviderErrors";
import { analyticsKeyOnGateway } from "@/server/features/analytics/gatewayAnalytics";
import { AnalyticsKeyConnectionRepository } from "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository";
import { encryptApiKey } from "@/server/lib/apiKeyEncryption";
import { AppError } from "@/server/lib/errors";
import {
  createSimpleAnalyticsClient,
  SIMPLE_ANALYTICS_HOST,
  SIMPLE_TOOLS_HOST,
} from "@/server/lib/simpleAnalyticsClient";
import { AnalyticsProvider } from "@/shared/analytics";

const provider = AnalyticsProvider.SimpleAnalytics;

async function connect(input: {
  projectId: string;
  organizationId: string;
  userId: string;
  apiKey: string;
  tools?: boolean;
  siteDomain: string;
}) {
  if (await analyticsKeyOnGateway())
    throw new AppError(
      "VALIDATION_ERROR",
      "Simple Analytics is unavailable on the Every App gateway.",
    );
  const encrypted = await encryptApiKey(input.apiKey);
  let timeZone: string;
  try {
    const today = new Date().toISOString().slice(0, 10);
    // A public site can hide its pages. Check page access before saving the key.
    const site = await createSimpleAnalyticsClient(
      input.siteDomain,
      input.apiKey,
      undefined,
      input.tools,
    )("site", { startDate: today, endDate: today });
    timeZone = site.timezone;
  } catch (error) {
    return { ok: false as const, problem: setupProblem(error) };
  }
  await AnalyticsKeyConnectionRepository.upsert({
    projectId: input.projectId,
    organizationId: input.organizationId,
    provider,
    host: input.tools ? SIMPLE_TOOLS_HOST : SIMPLE_ANALYTICS_HOST,
    ...encrypted,
    siteId: input.siteDomain,
    siteName: input.siteDomain,
    timeZone,
    connectedByUserId: input.userId,
  });
  await AnalyticsConnectionService.setActiveProvider(input.projectId, provider);
  return { ok: true as const };
}
export const SimpleAnalyticsService = {
  connect,
  getConnection: (projectId: string) =>
    AnalyticsKeyConnectionRepository.getByProjectId(projectId, provider),
  disconnect: (projectId: string) =>
    AnalyticsKeyConnectionRepository.deleteByProjectId(projectId, provider),
};
