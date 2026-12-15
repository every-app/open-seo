import { and, eq, ne, sql } from "drizzle-orm";
import { runBatch } from "@/db/runBatch";
import { db } from "@/db";
import { gscConnections } from "@/db/schema";
import { connectorIsMember } from "@/server/features/google/connectorIsMember";

export type GscConnection = typeof gscConnections.$inferSelect;

/** The project's connection, while the member who made it is still in the
 *  organization (see connectorIsMember). */
async function getByProjectId(
  projectId: string,
): Promise<GscConnection | null> {
  const rows = await db
    .select()
    .from(gscConnections)
    .where(
      and(
        eq(gscConnections.projectId, projectId),
        await connectorIsMember(gscConnections),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

async function upsert(input: {
  projectId: string;
  organizationId: string;
  siteUrl: string;
  platform?: string | null;
  platformHandle?: string | null;
  connectedByUserId: string;
  gscAccountId: string;
  connectedAccountEmail: string | null;
}): Promise<GscConnection> {
  const platform = input.platform ?? null;
  const platformHandle = input.platformHandle ?? null;
  // Give a different property a fresh identity. The old comparison state
  // and notifications cascade away, including during an in-place switch.
  await runBatch((tx) => [
    tx
      .delete(gscConnections)
      .where(
        and(
          eq(gscConnections.projectId, input.projectId),
          ne(gscConnections.siteUrl, input.siteUrl),
        ),
      ),
    tx
      .insert(gscConnections)
      .values({ id: crypto.randomUUID(), ...input, platform, platformHandle })
      .onConflictDoUpdate({
        target: gscConnections.projectId,
        set: {
          platform,
          platformHandle,
          organizationId: input.organizationId,
          connectedByUserId: input.connectedByUserId,
          gscAccountId: input.gscAccountId,
          connectedAccountEmail: sql`case
          when ${gscConnections.connectedByUserId} = ${input.connectedByUserId}
            and ${gscConnections.gscAccountId} = ${input.gscAccountId}
          then coalesce(${input.connectedAccountEmail}, ${gscConnections.connectedAccountEmail})
          else ${input.connectedAccountEmail}
        end`,
          updatedAt: sql`(current_timestamp)`,
        },
        setWhere: eq(gscConnections.siteUrl, input.siteUrl),
      }),
  ]);
  const row = await getByProjectId(input.projectId);
  if (!row || row.siteUrl !== input.siteUrl) {
    throw new Error("Failed to upsert gsc_connection");
  }
  return row;
}

async function deleteByProjectId(projectId: string): Promise<void> {
  await db
    .delete(gscConnections)
    .where(eq(gscConnections.projectId, projectId));
}

export const GscConnectionRepository = {
  getByProjectId,
  upsert,
  deleteByProjectId,
};
