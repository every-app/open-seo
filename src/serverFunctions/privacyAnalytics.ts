import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { PrivacyAnalyticsService } from "@/server/features/privacy-analytics/services/PrivacyAnalyticsService";
import { requireProjectContext } from "@/serverFunctions/middleware";

const projectScopedSchema = z.object({ projectId: z.string().min(1) });
const connectSchema = projectScopedSchema.extend({
  provider: z.enum(["umami", "plausible"]),
  baseUrl: z.string().trim().min(1).max(500),
  siteId: z.string().trim().min(1).max(200),
  // Umami only.
  username: z.string().trim().max(200).optional(),
  // The Umami password or the Plausible API key.
  secret: z.string().min(1).max(500),
});

export const getAnalyticsConnection = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => ({
    canManage: hasOrgPermission(context.role, { integration: ["manage"] }),
    connection: await PrivacyAnalyticsService.getConnectionSummary(
      context.projectId,
    ),
  }));

/** Reads the site once with the credentials before saving them. */
export const connectAnalytics = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(connectSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    return PrivacyAnalyticsService.connect({ ...data, userId: context.userId });
  });

export const disconnectAnalytics = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    await PrivacyAnalyticsService.disconnect(context.projectId);
    return { connected: false as const };
  });
