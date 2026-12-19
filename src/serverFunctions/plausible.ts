import { createServerFn } from "@tanstack/react-start";
import { waitUntil } from "cloudflare:workers";
import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import { requireOrgPermission } from "@/server/auth/org-gate";
import {
  analyticsKeyOnGateway,
  gatewayAnalyticsReady,
} from "@/server/features/analytics/gatewayAnalytics";
import { PlausibleService } from "@/server/features/plausible/services/PlausibleService";
import { canStoreApiKeys } from "@/server/lib/apiKeyEncryption";
import { captureServerEvent } from "@/server/lib/posthog";
import { AnalyticsProvider } from "@/shared/analytics";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { timeZoneSchema } from "@/types/schemas/schedule-time";

const projectScopedSchema = z.object({ projectId: z.string().min(1) });
const connectSchema = projectScopedSchema.extend({
  host: z.string().trim().min(1).max(500),
  // Absent behind an Every App gateway, which holds its own key.
  apiKey: z
    .string()
    .trim()
    .regex(/^[\x21-\x7e]{10,500}$/)
    .nullable(),
  // The site's domain as Plausible names it, such as example.com or
  // example.com/blog; the characters are the ones Plausible allows.
  siteDomain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[-./_:\p{L}\d]{1,253}$/u),
  timeZone: timeZoneSchema,
});

export const getPlausibleConnection = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    const keyOnGateway = await analyticsKeyOnGateway();
    const [connection, ready] = await Promise.all([
      PlausibleService.getConnection(context.projectId),
      keyOnGateway
        ? gatewayAnalyticsReady(AnalyticsProvider.Plausible)
        : canStoreApiKeys(),
    ]);
    return {
      connected: Boolean(connection),
      canManage: hasOrgPermission(context.role, { integration: ["manage"] }),
      keyOnGateway,
      // The gateway holds a Plausible key, or this install can encrypt one.
      ready,
      host: connection?.host ?? null,
      siteName: connection?.siteName ?? null,
      apiKeyHint: connection?.apiKeyHint ?? null,
    };
  });

export const connectPlausible = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(connectSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    const result = await PlausibleService.connect({
      projectId: context.projectId,
      organizationId: context.organizationId,
      userId: context.userId,
      host: data.host,
      apiKey: data.apiKey,
      siteDomain: data.siteDomain,
      timeZone: data.timeZone,
    });
    if (!result.ok) return { ok: false as const, problem: result.problem };
    waitUntil(
      captureServerEvent({
        distinctId: context.userId,
        event: "plausible:site_select",
        organizationId: context.organizationId,
        properties: { project_id: context.projectId },
      }),
    );
    return { ok: true as const };
  });

export const disconnectPlausible = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    await PlausibleService.disconnect(context.projectId);
    waitUntil(
      captureServerEvent({
        distinctId: context.userId,
        event: "plausible:disconnect",
        organizationId: context.organizationId,
        properties: { project_id: context.projectId },
      }),
    );
    return { connected: false as const };
  });
