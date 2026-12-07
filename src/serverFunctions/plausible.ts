import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import { PlausibleService } from "@/server/features/plausible/services/PlausibleService";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { requireProjectContext } from "@/serverFunctions/middleware";

const projectScopedSchema = z.object({ projectId: z.string().min(1) });
const connectSchema = projectScopedSchema.extend({
  siteId: z.string().trim().min(1).max(255),
  apiKey: z.string().trim().min(1).max(512),
  baseUrl: z.string().trim().max(2048).optional(),
});

export const getPlausibleConnection = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => ({
    ...(await PlausibleService.getStatus(context.projectId)),
    canManage: hasOrgPermission(context.role, { integration: ["manage"] }),
  }));

export const connectPlausible = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(connectSchema)
  .handler(({ context, data }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    return PlausibleService.connect({
      projectId: context.projectId,
      organizationId: context.organizationId,
      userId: context.userId,
      siteId: data.siteId,
      apiKey: data.apiKey,
      baseUrl: data.baseUrl || undefined,
    });
  });

export const listPlausibleSites = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(connectSchema.omit({ siteId: true }))
  .handler(({ context, data }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    return PlausibleService.listSites({
      apiKey: data.apiKey,
      baseUrl: data.baseUrl || undefined,
      projectDomain: context.project.domain ?? null,
    });
  });

export const disconnectPlausible = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    requireOrgPermission(context, { integration: ["manage"] });
    await PlausibleService.disconnect(context.projectId);
    return { connected: false as const };
  });

export const getPlausibleDashboardReport = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(({ context }) =>
    PlausibleService.getDashboardReport(context.projectId),
  );
