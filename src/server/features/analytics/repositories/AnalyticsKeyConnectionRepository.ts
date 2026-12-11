import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { analyticsKeyConnections } from "@/db/schema";
import { connectorIsMember } from "@/server/features/google/connectorIsMember";
import type { ApiKeyAnalyticsProvider } from "@/shared/analytics";

export type AnalyticsKeyConnection =
  typeof analyticsKeyConnections.$inferSelect;

/** The project's connection to `provider`, while the member who made it is
 *  still in the organization (see connectorIsMember). */
async function getByProjectId(
  projectId: string,
  provider: ApiKeyAnalyticsProvider,
): Promise<AnalyticsKeyConnection | null> {
  const rows = await db
    .select()
    .from(analyticsKeyConnections)
    .where(
      and(
        eq(analyticsKeyConnections.projectId, projectId),
        eq(analyticsKeyConnections.provider, provider),
        await connectorIsMember(analyticsKeyConnections),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

async function upsert(input: {
  projectId: string;
  organizationId: string;
  provider: ApiKeyAnalyticsProvider;
  host: string;
  encryptedApiKey: string | null;
  apiKeyHint: string | null;
  siteId: string;
  siteName: string;
  timeZone: string;
  connectedByUserId: string;
}): Promise<AnalyticsKeyConnection> {
  const { projectId: _projectId, provider: _provider, ...changes } = input;
  const [row] = await db
    .insert(analyticsKeyConnections)
    .values({ id: crypto.randomUUID(), ...input })
    .onConflictDoUpdate({
      target: [
        analyticsKeyConnections.projectId,
        analyticsKeyConnections.provider,
      ],
      set: { ...changes, updatedAt: sql`(current_timestamp)` },
    })
    .returning();
  if (!row) throw new Error("Failed to upsert analytics_key_connection");
  return row;
}

async function deleteByProjectId(
  projectId: string,
  provider: ApiKeyAnalyticsProvider,
): Promise<void> {
  await db
    .delete(analyticsKeyConnections)
    .where(
      and(
        eq(analyticsKeyConnections.projectId, projectId),
        eq(analyticsKeyConnections.provider, provider),
      ),
    );
}

export const AnalyticsKeyConnectionRepository = {
  getByProjectId,
  upsert,
  deleteByProjectId,
};
