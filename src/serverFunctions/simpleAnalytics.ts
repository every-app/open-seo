import { createServerFn } from "@tanstack/react-start";
import { waitUntil } from "cloudflare:workers";
import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { analyticsKeyOnGateway } from "@/server/features/analytics/gatewayAnalytics";
import { SimpleAnalyticsService } from "@/server/features/simpleAnalytics/services/SimpleAnalyticsService";
import {
  beginApproval,
  redeemApproval,
} from "@/server/lib/simpleAnalyticsApproval";
import { canStoreApiKeys } from "@/server/lib/apiKeyEncryption";
import { captureServerEvent } from "@/server/lib/posthog";
import { simpleAnalyticsCredentials } from "@/shared/simpleAnalytics";
import { requireProjectContext } from "@/serverFunctions/middleware";

const projectScopedSchema = z.object({ projectId: z.string().min(1) });
const siteSchema = projectScopedSchema.extend({
  siteDomain: simpleAnalyticsCredentials.shape.siteDomain,
});
const connectSchema = z.union([
  siteSchema.extend({ ticket: z.string().min(1).max(8192) }),
  projectScopedSchema.extend(simpleAnalyticsCredentials.shape),
]);
export const startSimpleAnalyticsApproval = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(siteSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    return beginApproval({
      projectId: context.projectId,
      userId: context.userId,
      siteDomain: data.siteDomain,
    });
  });

export const getSimpleAnalyticsConnection = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    const keyOnGateway = await analyticsKeyOnGateway();
    const [connection, ready] = await Promise.all([
      SimpleAnalyticsService.getConnection(context.projectId),
      keyOnGateway ? false : canStoreApiKeys(),
    ]);
    return {
      connected: Boolean(connection),
      canManage: hasOrgPermission(context.role, { integration: ["manage"] }),
      keyOnGateway,
      ready,
      host: connection?.host ?? null,
      siteName: connection?.siteName ?? null,
      apiKeyHint: connection?.apiKeyHint ?? null,
    };
  });

export const connectSimpleAnalytics = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(connectSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    const apiKey =
      "ticket" in data
        ? await redeemApproval(
            {
              projectId: context.projectId,
              userId: context.userId,
              siteDomain: data.siteDomain,
            },
            data.ticket,
          )
        : data.apiKey;
    if (!apiKey) return { ok: false as const, pending: true as const };
    const result = await SimpleAnalyticsService.connect({
      projectId: context.projectId,
      organizationId: context.organizationId,
      userId: context.userId,
      apiKey,
      tools: "ticket" in data,
      siteDomain: data.siteDomain,
    });
    if (!result.ok) return { ok: false as const, problem: result.problem };
    waitUntil(
      captureServerEvent({
        distinctId: context.userId,
        event: "simple_analytics:site_select",
        organizationId: context.organizationId,
        properties: { project_id: context.projectId },
      }),
    );
    return { ok: true as const };
  });

export const disconnectSimpleAnalytics = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    await SimpleAnalyticsService.disconnect(context.projectId);
    waitUntil(
      captureServerEvent({
        distinctId: context.userId,
        event: "simple_analytics:disconnect",
        organizationId: context.organizationId,
        properties: { project_id: context.projectId },
      }),
    );
    return { connected: false as const };
  });
