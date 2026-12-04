import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import { InsightDashboardService } from "@/server/features/insight-dashboards/services/InsightDashboardService";
import { InsightReportService } from "@/server/features/insight-dashboards/services/InsightReportService";
import { insightMetricIds, insightRangeSchema } from "@/shared/insight-metrics";
import { requireProjectContext } from "@/serverFunctions/middleware";

const projectSchema = z.object({ projectId: z.string().min(1) });
const saveSchema = projectSchema.extend({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(80),
  metricIds: z
    .array(z.enum(insightMetricIds))
    .min(1)
    .max(insightMetricIds.length)
    .refine((ids) => new Set(ids).size === ids.length, "Métricas duplicadas"),
});

export const listInsightDashboards = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectSchema)
  .handler(async ({ context }) => ({
    views: (await InsightDashboardService.list(context.projectId)).map(
      (view) => ({
        ...view,
        editable: view.createdByUserId === context.userId,
      }),
    ),
    canReadCommercial: hasOrgPermission(context.role, { commercial: ["read"] }),
  }));

export const saveInsightDashboard = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(saveSchema)
  .handler(({ context, data }) =>
    InsightDashboardService.save({
      id: data.id,
      projectId: context.projectId,
      userId: context.userId,
      name: data.name,
      metricIds: data.metricIds,
      canReadCommercial: hasOrgPermission(context.role, {
        commercial: ["read"],
      }),
    }),
  );

export const deleteInsightDashboard = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectSchema.extend({ id: z.string().uuid() }))
  .handler(({ context, data }) =>
    InsightDashboardService.remove(context.projectId, data.id, context.userId),
  );

export const generateInsightReport = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    projectSchema.extend({
      dashboardId: z.string().uuid(),
      dateRange: insightRangeSchema,
    }),
  )
  .handler(({ context, data }) =>
    InsightReportService.generate({
      projectId: context.projectId,
      organizationId: context.organizationId,
      userId: context.userId,
      dashboardId: data.dashboardId,
      dateRange: data.dateRange,
      canReadCommercial: hasOrgPermission(context.role, {
        commercial: ["read"],
      }),
    }),
  );
