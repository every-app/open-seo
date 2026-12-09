import { and, asc, count, desc, eq, inArray, max, sql } from "drizzle-orm";
import { db } from "@/db";
import { rankTrackingConfigs, rankTrackingKeywords } from "@/db/schema";
import { DB_BATCH_SIZE, executeInBatches, type runBatch } from "@/db/runBatch";

export function keywordInsertStatements(
  tx: Parameters<Parameters<typeof runBatch>[0]>[0],
  keywords: (typeof rankTrackingKeywords.$inferInsert)[],
) {
  const statements = [];
  // Each copied row binds up to 5 columns (including pinnedAt); 15 rows = 75
  // params, staying comfortably under D1's ~100 bound-parameter per-statement cap.
  const insertBatchSize = 15;
  for (let i = 0; i < keywords.length; i += insertBatchSize) {
    statements.push(
      tx
        .insert(rankTrackingKeywords)
        .values(keywords.slice(i, i + insertBatchSize))
        .onConflictDoNothing(),
    );
  }
  return statements;
}

export async function getKeywordsForConfig(configId: string) {
  return db
    .select()
    .from(rankTrackingKeywords)
    .where(eq(rankTrackingKeywords.configId, configId))
    .orderBy(rankTrackingKeywords.createdAt);
}

/** A project's most important tracked keywords: pinned first, then by search volume. */
export async function getTopKeywordsForProject(
  projectId: string,
  limit: number,
) {
  const volume = max(rankTrackingKeywords.searchVolume);
  const rows = await db
    .select({ keyword: rankTrackingKeywords.keyword })
    .from(rankTrackingKeywords)
    .innerJoin(
      rankTrackingConfigs,
      eq(rankTrackingConfigs.id, rankTrackingKeywords.configId),
    )
    .where(
      and(
        eq(rankTrackingConfigs.projectId, projectId),
        eq(rankTrackingConfigs.isActive, true),
      ),
    )
    .groupBy(rankTrackingKeywords.keyword)
    // CASE puts nulls last in both SQLite and Postgres.
    .orderBy(
      sql`min(CASE WHEN ${rankTrackingKeywords.pinnedAt} IS NULL THEN 1 ELSE 0 END)`,
      sql`CASE WHEN ${volume} IS NULL THEN 1 ELSE 0 END`,
      desc(volume),
      asc(rankTrackingKeywords.keyword),
    )
    .limit(limit);
  return rows.map((row) => row.keyword);
}

export async function addKeywordsToConfig(
  keywords: (typeof rankTrackingKeywords.$inferInsert)[],
) {
  const insertedIds: string[] = [];

  // Keep each statement below D1's bound-parameter limit and return only rows
  // that actually won the unique(config_id, keyword) race.
  const insertBatchSize = 25;
  for (let i = 0; i < keywords.length; i += insertBatchSize) {
    const chunk = keywords.slice(i, i + insertBatchSize);
    const inserted = await db
      .insert(rankTrackingKeywords)
      .values(chunk)
      .onConflictDoNothing()
      .returning({ id: rankTrackingKeywords.id });
    insertedIds.push(...inserted.map((row) => row.id));
  }

  return insertedIds;
}

export async function removeKeywordsFromConfig(
  keywordIds: string[],
  configId: string,
) {
  if (keywordIds.length === 0) return [];

  const removedIds: string[] = [];
  // One extra bind is used by configId; keep each IN list below D1's ~100
  // parameter ceiling while preserving the config ownership predicate.
  const deleteBatchSize = 90;
  for (let i = 0; i < keywordIds.length; i += deleteBatchSize) {
    const chunk = keywordIds.slice(i, i + deleteBatchSize);
    const removed = await db
      .delete(rankTrackingKeywords)
      .where(
        and(
          inArray(rankTrackingKeywords.id, chunk),
          eq(rankTrackingKeywords.configId, configId),
        ),
      )
      .returning({ id: rankTrackingKeywords.id });
    removedIds.push(...removed.map((row) => row.id));
  }
  return removedIds;
}

export async function setKeywordsPinned(
  keywordIds: string[],
  configId: string,
  pinned: boolean,
) {
  const pinnedAt = pinned ? new Date().toISOString() : null;
  const updatedIds: string[] = [];
  // Same IN-list ceiling as removeKeywordsFromConfig, plus two binds for
  // configId and pinnedAt.
  const updateBatchSize = 90;
  for (let i = 0; i < keywordIds.length; i += updateBatchSize) {
    const chunk = keywordIds.slice(i, i + updateBatchSize);
    const updated = await db
      .update(rankTrackingKeywords)
      .set({ pinnedAt })
      .where(
        and(
          inArray(rankTrackingKeywords.id, chunk),
          eq(rankTrackingKeywords.configId, configId),
        ),
      )
      .returning({ id: rankTrackingKeywords.id });
    updatedIds.push(...updated.map((row) => row.id));
  }
  return updatedIds;
}

export async function updateKeywordMetrics(
  updates: Array<{
    id: string;
    searchVolume: number | null;
    keywordDifficulty: number | null;
    cpc: number | null;
    metricsFetchedAt: string;
  }>,
) {
  await executeInBatches(updates, (tx, u) =>
    tx
      .update(rankTrackingKeywords)
      .set({
        searchVolume: u.searchVolume,
        keywordDifficulty: u.keywordDifficulty,
        cpc: u.cpc,
        metricsFetchedAt: u.metricsFetchedAt,
      })
      .where(eq(rankTrackingKeywords.id, u.id)),
  );
}

/** Keyword counts keyed by config id. Configs with no keywords are absent. */
export async function getKeywordCountsForConfigs(configIds: string[]) {
  // Chunked so the IN list stays under D1's ~100 bound-parameter cap.
  const counts = new Map<string, number>();
  for (let i = 0; i < configIds.length; i += DB_BATCH_SIZE) {
    const chunk = configIds.slice(i, i + DB_BATCH_SIZE);
    const rows = await db
      .select({ configId: rankTrackingKeywords.configId, value: count() })
      .from(rankTrackingKeywords)
      .where(inArray(rankTrackingKeywords.configId, chunk))
      .groupBy(rankTrackingKeywords.configId);
    for (const row of rows) counts.set(row.configId, row.value);
  }
  return counts;
}
