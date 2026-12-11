import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { analyticsConnections } from "@/db/schema";

export type AnalyticsConnection = typeof analyticsConnections.$inferSelect;

async function getByProjectId(
  projectId: string,
): Promise<AnalyticsConnection | null> {
  const rows = await db
    .select()
    .from(analyticsConnections)
    .where(eq(analyticsConnections.projectId, projectId))
    .limit(1);
  return rows[0] ?? null;
}

async function upsert(
  input: Omit<AnalyticsConnection, "id" | "createdAt" | "updatedAt">,
): Promise<void> {
  await db
    .insert(analyticsConnections)
    .values({ id: crypto.randomUUID(), ...input })
    .onConflictDoUpdate({
      target: analyticsConnections.projectId,
      set: { ...input, updatedAt: sql`(current_timestamp)` },
    });
}

async function deleteByProjectId(projectId: string): Promise<void> {
  await db
    .delete(analyticsConnections)
    .where(eq(analyticsConnections.projectId, projectId));
}

export const AnalyticsConnectionRepository = {
  getByProjectId,
  upsert,
  deleteByProjectId,
};
