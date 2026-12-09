import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { runBatch } from "@/db/runBatch";
import { insightDashboards, insightDashboardWidgets } from "@/db/schema";
import type { InsightMetricId } from "@/shared/insight-metrics";

async function list(projectId: string) {
  const [views, widgets] = await Promise.all([
    db
      .select()
      .from(insightDashboards)
      .where(eq(insightDashboards.projectId, projectId))
      .orderBy(desc(insightDashboards.updatedAt)),
    db
      .select()
      .from(insightDashboardWidgets)
      .where(eq(insightDashboardWidgets.projectId, projectId))
      .orderBy(insightDashboardWidgets.sortOrder),
  ]);
  return views.map((view) => ({
    ...view,
    metricIds: widgets
      .filter((widget) => widget.dashboardId === view.id)
      .map((widget) => widget.metricId),
  }));
}

async function get(projectId: string, id: string) {
  const [view] = await db
    .select()
    .from(insightDashboards)
    .where(
      and(
        eq(insightDashboards.projectId, projectId),
        eq(insightDashboards.id, id),
      ),
    )
    .limit(1);
  return view ?? null;
}

async function save(params: {
  id: string;
  projectId: string;
  userId: string;
  name: string;
  metricIds: InsightMetricId[];
  isUpdate: boolean;
}) {
  const now = new Date().toISOString();
  await runBatch((tx) => [
    params.isUpdate
      ? tx
          .update(insightDashboards)
          .set({ name: params.name, updatedAt: now })
          .where(
            and(
              eq(insightDashboards.projectId, params.projectId),
              eq(insightDashboards.id, params.id),
              eq(insightDashboards.createdByUserId, params.userId),
            ),
          )
      : tx.insert(insightDashboards).values({
          id: params.id,
          projectId: params.projectId,
          name: params.name,
          createdByUserId: params.userId,
          createdAt: now,
          updatedAt: now,
        }),
    ...(params.isUpdate
      ? [
          tx
            .delete(insightDashboardWidgets)
            .where(
              and(
                eq(insightDashboardWidgets.projectId, params.projectId),
                eq(insightDashboardWidgets.dashboardId, params.id),
              ),
            ),
        ]
      : []),
    ...params.metricIds.map((metricId, sortOrder) =>
      tx.insert(insightDashboardWidgets).values({
        id: crypto.randomUUID(),
        dashboardId: params.id,
        projectId: params.projectId,
        metricId,
        sortOrder,
      }),
    ),
  ]);
  return {
    id: params.id,
    name: params.name,
    metricIds: params.metricIds,
    updatedAt: now,
  };
}

async function remove(projectId: string, id: string, userId: string) {
  await db
    .delete(insightDashboards)
    .where(
      and(
        eq(insightDashboards.projectId, projectId),
        eq(insightDashboards.id, id),
        eq(insightDashboards.createdByUserId, userId),
      ),
    );
}

export const InsightDashboardRepository = { list, get, save, remove };
