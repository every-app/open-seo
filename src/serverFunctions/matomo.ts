import { createServerFn } from "@tanstack/react-start";
import { waitUntil } from "cloudflare:workers";
import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { analyticsKeyOnGateway } from "@/server/features/analytics/gatewayAnalytics";
import { MatomoService } from "@/server/features/matomo/services/MatomoService";
import { canStoreApiKeys } from "@/server/lib/apiKeyEncryption";
import { captureServerEvent } from "@/server/lib/posthog";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { timeZoneSchema } from "@/types/schemas/schedule-time";

const projectScopedSchema = z.object({ projectId: z.string().min(1) });
const credentialsSchema = projectScopedSchema.extend({
  host: z.string().trim().min(1).max(500),
  tokenAuth: z
    .string()
    .trim()
    .regex(/^[\x21-\x7e]{16,500}$/),
});
const connectSchema = credentialsSchema.extend({
  siteId: z.string().regex(/^\d{1,10}$/),
  timeZone: timeZoneSchema,
});

export const getMatomoConnection = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    const keyOnGateway = await analyticsKeyOnGateway();
    const [connection, canStore] = await Promise.all([
      MatomoService.getConnection(context.projectId),
      canStoreApiKeys(),
    ]);
    return {
      connected: Boolean(connection),
      canManage: hasOrgPermission(context.role, { integration: ["manage"] }),
      // The gateway holds no Matomo key, so the token is always entered here.
      keyOnGateway: false as boolean,
      ready: !keyOnGateway && canStore,
      host: connection?.host ?? null,
      siteName: connection?.siteName ?? null,
      apiKeyHint: connection?.apiKeyHint ?? null,
    };
  });

/** The Matomo sites an entered address and token can view. Saves nothing. */
export const listMatomoSites = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(credentialsSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    return MatomoService.listSites({
      host: data.host,
      tokenAuth: data.tokenAuth,
    });
  });

export const connectMatomo = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(connectSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    const result = await MatomoService.connect({
      projectId: context.projectId,
      organizationId: context.organizationId,
      userId: context.userId,
      host: data.host,
      tokenAuth: data.tokenAuth,
      siteId: data.siteId,
      browserTimeZone: data.timeZone,
    });
    if (!result.ok) return { ok: false as const, problem: result.problem };
    waitUntil(
      captureServerEvent({
        distinctId: context.userId,
        event: "matomo:site_select",
        organizationId: context.organizationId,
        properties: { project_id: context.projectId },
      }),
    );
    return { ok: true as const };
  });

export const disconnectMatomo = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    await MatomoService.disconnect(context.projectId);
    waitUntil(
      captureServerEvent({
        distinctId: context.userId,
        event: "matomo:disconnect",
        organizationId: context.organizationId,
        properties: { project_id: context.projectId },
      }),
    );
    return { connected: false as const };
  });
