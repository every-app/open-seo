import { createServerFn } from "@tanstack/react-start";
import { waitUntil } from "cloudflare:workers";
import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { analyticsKeyOnGateway } from "@/server/features/analytics/gatewayAnalytics";
import { RybbitService } from "@/server/features/rybbit/services/RybbitService";
import { canStoreApiKeys } from "@/server/lib/apiKeyEncryption";
import { captureServerEvent } from "@/server/lib/posthog";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { timeZoneSchema } from "@/types/schemas/schedule-time";

const projectScopedSchema = z.object({ projectId: z.string().min(1) });
const credentialsSchema = projectScopedSchema.extend({
  host: z.string().trim().min(1).max(500),
  apiKey: z
    .string()
    .trim()
    .regex(/^[\x21-\x7e]{10,500}$/),
});
const connectSchema = credentialsSchema.extend({
  siteId: z.string().regex(/^[\w-]{1,64}$/),
  timeZone: timeZoneSchema,
});

export const getRybbitConnection = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    const keyOnGateway = await analyticsKeyOnGateway();
    const [connection, ready] = await Promise.all([
      RybbitService.getConnection(context.projectId),
      // An Every App gateway has no Rybbit provider to hold a key.
      keyOnGateway ? false : canStoreApiKeys(),
    ]);
    return {
      connected: Boolean(connection),
      canManage: hasOrgPermission(context.role, { integration: ["manage"] }),
      keyOnGateway,
      // This install can encrypt a key.
      ready,
      host: connection?.host ?? null,
      siteName: connection?.siteName ?? null,
      apiKeyHint: connection?.apiKeyHint ?? null,
    };
  });

/** The Rybbit sites an entered address and key can read. Saves nothing. */
export const listRybbitSites = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(credentialsSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    return RybbitService.listSites({ host: data.host, apiKey: data.apiKey });
  });

export const connectRybbit = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(connectSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    const result = await RybbitService.connect({
      projectId: context.projectId,
      organizationId: context.organizationId,
      userId: context.userId,
      host: data.host,
      apiKey: data.apiKey,
      siteId: data.siteId,
      timeZone: data.timeZone,
    });
    if (!result.ok) return { ok: false as const, problem: result.problem };
    waitUntil(
      captureServerEvent({
        distinctId: context.userId,
        event: "rybbit:site_select",
        organizationId: context.organizationId,
        properties: { project_id: context.projectId },
      }),
    );
    return { ok: true as const };
  });

export const disconnectRybbit = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    await RybbitService.disconnect(context.projectId);
    waitUntil(
      captureServerEvent({
        distinctId: context.userId,
        event: "rybbit:disconnect",
        organizationId: context.organizationId,
        properties: { project_id: context.projectId },
      }),
    );
    return { connected: false as const };
  });
