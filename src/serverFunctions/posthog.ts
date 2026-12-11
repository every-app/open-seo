import { createServerFn } from "@tanstack/react-start";
import { waitUntil } from "cloudflare:workers";
import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import { requireOrgPermission } from "@/server/auth/org-gate";
import {
  analyticsKeyOnGateway,
  gatewayAnalyticsReady,
} from "@/server/features/analytics/gatewayAnalytics";
import { PosthogService } from "@/server/features/posthog/services/PosthogService";
import { canStoreApiKeys } from "@/server/lib/apiKeyEncryption";
import { captureServerEvent } from "@/server/lib/posthog";
import { AnalyticsProvider } from "@/shared/analytics";
import { requireProjectContext } from "@/serverFunctions/middleware";

const projectScopedSchema = z.object({ projectId: z.string().min(1) });
// Personal API keys start with phx_. A project key (phc_) can only send events.
const credentialsSchema = projectScopedSchema.extend({
  host: z.string().trim().min(1).max(500),
  // Absent behind an Every App gateway, which holds its own key.
  apiKey: z
    .string()
    .trim()
    .regex(/^phx_[A-Za-z0-9]{10,200}$/)
    .nullable(),
});
const connectSchema = credentialsSchema.extend({
  posthogProjectId: z.string().regex(/^\d{1,20}$/),
});

export const getPosthogConnection = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    const keyOnGateway = await analyticsKeyOnGateway();
    const [connection, ready] = await Promise.all([
      PosthogService.getConnection(context.projectId),
      keyOnGateway
        ? gatewayAnalyticsReady(AnalyticsProvider.PostHog)
        : canStoreApiKeys(),
    ]);
    return {
      connected: Boolean(connection),
      canManage: hasOrgPermission(context.role, { integration: ["manage"] }),
      keyOnGateway,
      // The gateway holds a PostHog key, or this install can encrypt one.
      ready,
      host: connection?.host ?? null,
      siteName: connection?.siteName ?? null,
      apiKeyHint: connection?.apiKeyHint ?? null,
    };
  });

/** The PostHog projects an entered address and key can read. Saves nothing. */
export const listPosthogProjects = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(credentialsSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    return PosthogService.listProjects({
      host: data.host,
      apiKey: data.apiKey,
    });
  });

export const connectPosthog = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(connectSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    const result = await PosthogService.connect({
      projectId: context.projectId,
      organizationId: context.organizationId,
      userId: context.userId,
      host: data.host,
      apiKey: data.apiKey,
      posthogProjectId: data.posthogProjectId,
    });
    if (!result.ok) return { ok: false as const, problem: result.problem };
    waitUntil(
      captureServerEvent({
        distinctId: context.userId,
        event: "posthog:project_select",
        organizationId: context.organizationId,
        properties: { project_id: context.projectId },
      }),
    );
    return { ok: true as const };
  });

export const disconnectPosthog = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    await PosthogService.disconnect(context.projectId);
    waitUntil(
      captureServerEvent({
        distinctId: context.userId,
        event: "posthog:disconnect",
        organizationId: context.organizationId,
        properties: { project_id: context.projectId },
      }),
    );
    return { connected: false as const };
  });
