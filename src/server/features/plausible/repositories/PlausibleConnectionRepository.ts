import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { plausibleConnections } from "@/db/schema";

export type PlausibleConnection = typeof plausibleConnections.$inferSelect;

async function getByProjectId(
  projectId: string,
): Promise<PlausibleConnection | null> {
  const rows = await db
    .select()
    .from(plausibleConnections)
    .where(eq(plausibleConnections.projectId, projectId))
    .limit(1);
  return rows[0] ?? null;
}

async function upsert(input: {
  projectId: string;
  organizationId: string;
  baseUrl: string;
  siteId: string;
  encryptedApiKey: string;
  connectedByUserId: string;
}): Promise<void> {
  await db
    .insert(plausibleConnections)
    .values({ id: crypto.randomUUID(), ...input })
    .onConflictDoUpdate({
      target: plausibleConnections.projectId,
      set: {
        organizationId: input.organizationId,
        baseUrl: input.baseUrl,
        siteId: input.siteId,
        encryptedApiKey: input.encryptedApiKey,
        connectedByUserId: input.connectedByUserId,
        updatedAt: sql`(current_timestamp)`,
      },
    });
}

async function deleteByProjectId(projectId: string): Promise<void> {
  await db
    .delete(plausibleConnections)
    .where(eq(plausibleConnections.projectId, projectId));
}

export const PlausibleConnectionRepository = {
  getByProjectId,
  upsert,
  deleteByProjectId,
};
