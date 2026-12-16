import { createServerFn } from "@tanstack/react-start";
import { waitUntil } from "cloudflare:workers";
import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import { requireOrgPermission } from "@/server/auth/org-gate";
import {
  analyticsKeyOnGateway,
  gatewayAnalyticsReady,
} from "@/server/features/analytics/gatewayAnalytics";
import { UmamiService } from "@/server/features/umami/services/UmamiService";
import { canStoreApiKeys } from "@/server/lib/apiKeyEncryption";
import { captureServerEvent } from "@/server/lib/posthog";
import { AnalyticsProvider } from "@/shared/analytics";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { timeZoneSchema } from "@/types/schemas/schedule-time";

const projectScopedSchema = z.object({ projectId: z.string().min(1) });
const credentialsSchema = projectScopedSchema.extend({
  host: z.string().trim().min(1).max(500),
  // Absent behind an Every App gateway, which holds its own key.
  apiKey: z
    .string()
    .trim()
    .regex(/^[\x21-\x7e]{10,500}$/)
    .nullable(),
});
const connectSchema = credentialsSchema.extend({
  websiteId: z.string().uuid(),
  timeZone: timeZoneSchema,
});

export const getUmamiConnection = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    const keyOnGateway = await analyticsKeyOnGateway();
    const [connection, ready] = await Promise.all([
      UmamiService.getConnection(context.projectId),
      keyOnGateway
        ? gatewayAnalyticsReady(AnalyticsProvider.Umami)
        : canStoreApiKeys(),
    ]);
    return {
      connected: Boolean(connection),
      canManage: hasOrgPermission(context.role, { integration: ["manage"] }),
      keyOnGateway,
      // The gateway holds an Umami key, or this install can encrypt one.
      ready,
      host: connection?.host ?? null,
      siteName: connection?.siteName ?? null,
      apiKeyHint: connection?.apiKeyHint ?? null,
    };
  });

/** The Umami websites an entered address and key can view. Saves nothing. */
export const listUmamiWebsites = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(credentialsSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    return UmamiService.listWebsites({ host: data.host, apiKey: data.apiKey });
  });

export const connectUmami = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(connectSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    const result = await UmamiService.connect({
      projectId: context.projectId,
      organizationId: context.organizationId,
      userId: context.userId,
      host: data.host,
      apiKey: data.apiKey,
      websiteId: data.websiteId,
      timeZone: data.timeZone,
    });
    if (!result.ok) return { ok: false as const, problem: result.problem };
    waitUntil(
      captureServerEvent({
        distinctId: context.userId,
        event: "umami:website_select",
        organizationId: context.organizationId,
        properties: { project_id: context.projectId },
      }),
    );
    return { ok: true as const };
  });

export const disconnectUmami = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    await UmamiService.disconnect(context.projectId);
    waitUntil(
      captureServerEvent({
        distinctId: context.userId,
        event: "umami:disconnect",
        organizationId: context.organizationId,
        properties: { project_id: context.projectId },
      }),
    );
    return { connected: false as const };
  });
