import { rankRunIsActive, rankRunIsVisible } from "./rankMarketQueries";
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import type { InferInsertModel } from "drizzle-orm";
import { db } from "@/db";
import { rankCheckRuns, rankSnapshots, rankTrackingConfigs } from "@/db/schema";
import { toRankTrackingTimestamp } from "@/server/features/rank-tracking/rankTrackingTimestamps";
import { devicesCount } from "@/shared/rank-tracking";
import { executeInBatches } from "@/db/runBatch";

// ---------------------------------------------------------------------------
// Run CRUD
// ---------------------------------------------------------------------------

/**
 * Start a run only if the observed market still matches. The partial unique
 * index on active runs rejects a second run for the tracker.
 */
export async function tryCreateRun(data: {
  id: string;
  configId: string;
  projectId: string;
  keywordsTotal: number;
  isSubsetRun?: boolean;
  marketVersion: number;
}) {
  const inserted = await db
    .insert(rankCheckRuns)
    .select((qb) =>
      qb
        .select({
          id: sql`${data.id}`.as("id"),
          configId: rankTrackingConfigs.id,
          projectId: rankTrackingConfigs.projectId,
          status: sql`'pending'`.as("status"),
          marketVersion: rankTrackingConfigs.marketVersion,
          keywordsTotal: sql`cast(${data.keywordsTotal} as integer)`.as(
            "keywords_total",
          ),
          keywordsChecked: sql`0`.as("keywords_checked"),
          isSubsetRun: (data.isSubsetRun ? sql`true` : sql`false`).as(
            "is_subset_run",
          ),
          errorMessage: sql`null`.as("error_message"),
          domain: rankTrackingConfigs.domain,
          locationCode: rankTrackingConfigs.locationCode,
          locationName: rankTrackingConfigs.locationName,
          languageCode: rankTrackingConfigs.languageCode,
          startedAt: sql`${toRankTrackingTimestamp(new Date())}`.as(
            "started_at",
          ),
          completedAt: sql`null`.as("completed_at"),
        })
        .from(rankTrackingConfigs)
        .where(
          and(
            eq(rankTrackingConfigs.id, data.configId),
            eq(rankTrackingConfigs.projectId, data.projectId),
            eq(rankTrackingConfigs.marketVersion, data.marketVersion),
          ),
        ),
    )
    .onConflictDoNothing()
    .returning({ id: rankCheckRuns.id });
  return Boolean(inserted[0]);
}

/**
 * Updates a run that is still pending or running, and reports whether it did.
 * A completed or failed run is final: the stale-run cleanup and the workflow
 * can race, and the loser must not bring a finished run back to life.
 */
export async function updateRun(
  runId: string,
  data: Partial<InferInsertModel<typeof rankCheckRuns>>,
) {
  const updated = await db
    .update(rankCheckRuns)
    .set(data)
    .where(and(eq(rankCheckRuns.id, runId), rankRunIsActive()))
    .returning({ id: rankCheckRuns.id });
  return updated.length > 0;
}

export async function getRunById(runId: string) {
  const rows = await db
    .select()
    .from(rankCheckRuns)
    .where(eq(rankCheckRuns.id, runId))
    .limit(1);
  return rows[0] ?? null;
}

export async function getLatestRunForConfig(configId: string) {
  const rows = await db
    .select()
    .from(rankCheckRuns)
    .where(and(eq(rankCheckRuns.configId, configId), rankRunIsVisible()))
    .orderBy(desc(rankRunIsActive()), desc(rankCheckRuns.startedAt))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Returns the currently active (pending or running) run for a config, if any.
 * At most one such row exists, enforced by the partial unique index.
 */
export async function getActiveRunForConfig(configId: string) {
  const rows = await db
    .select()
    .from(rankCheckRuns)
    .where(and(eq(rankCheckRuns.configId, configId), rankRunIsActive()))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Task units (keywords × devices) of every check still pending or running,
 * across all organizations. Runs started before `since` are left out: a stuck
 * run stays "running" until its tracker is checked again.
 */
export async function getTaskUnitsInFlight(since: Date) {
  const runs = await db
    .select({
      keywordsTotal: rankCheckRuns.keywordsTotal,
      devices: rankTrackingConfigs.devices,
    })
    .from(rankCheckRuns)
    .innerJoin(
      rankTrackingConfigs,
      eq(rankCheckRuns.configId, rankTrackingConfigs.id),
    )
    .where(
      and(
        rankRunIsActive(),
        gte(rankCheckRuns.startedAt, toRankTrackingTimestamp(since)),
      ),
    );
  return runs.reduce(
    (units, run) => units + run.keywordsTotal * devicesCount(run.devices),
    0,
  );
}

// ---------------------------------------------------------------------------
// Snapshots
// ---------------------------------------------------------------------------

export async function insertSnapshots(
  snapshots: Array<
    Omit<InferInsertModel<typeof rankSnapshots>, "id" | "checkedAt">
  >,
) {
  // Target the (run, keyword, device) unique index explicitly. An UNtargeted
  // ON CONFLICT DO NOTHING also swallows a primary-key collision, which would
  // silently drop every row if the `id` serial sequence ever drifts behind
  // max(id) (e.g. after a data import that copied explicit ids). Scoping the
  // clause to the intended dedupe index keeps re-runs idempotent while letting
  // a pk collision surface as a loud duplicate-key error instead of data loss.
  await executeInBatches(snapshots, (tx, snapshot) =>
    tx
      .insert(rankSnapshots)
      .values(snapshot)
      .onConflictDoNothing({
        target: [
          rankSnapshots.runId,
          rankSnapshots.trackingKeywordId,
          rankSnapshots.device,
        ],
      }),
  );
}

/** Insert snapshots, replacing the result of any already saved for the pair. */
export async function upsertSnapshots(
  snapshots: Array<
    Omit<InferInsertModel<typeof rankSnapshots>, "id" | "checkedAt">
  >,
) {
  await executeInBatches(snapshots, (tx, snapshot) =>
    tx
      .insert(rankSnapshots)
      .values(snapshot)
      .onConflictDoUpdate({
        target: [
          rankSnapshots.runId,
          rankSnapshots.trackingKeywordId,
          rankSnapshots.device,
        ],
        set: {
          position: snapshot.position,
          url: snapshot.url,
          serpFeatures: snapshot.serpFeatures,
        },
      }),
  );
}

/** Replace the ranking URL of saved snapshots. */
export async function updateSnapshotUrls(
  updates: Array<{ id: number; url: string }>,
) {
  await executeInBatches(updates, (tx, { id, url }) =>
    tx.update(rankSnapshots).set({ url }).where(eq(rankSnapshots.id, id)),
  );
}

/**
 * Delete "not found" snapshots, matched by run/keyword/device. A row that holds
 * a position is left alone.
 */
export async function deleteNotFoundSnapshots(
  keys: Array<{
    runId: string;
    trackingKeywordId: string;
    device: "desktop" | "mobile";
  }>,
) {
  await executeInBatches(keys, (tx, key) =>
    tx
      .delete(rankSnapshots)
      .where(
        and(
          eq(rankSnapshots.runId, key.runId),
          eq(rankSnapshots.trackingKeywordId, key.trackingKeywordId),
          eq(rankSnapshots.device, key.device),
          isNull(rankSnapshots.position),
        ),
      ),
  );
}

export async function getSnapshotsForRun(runId: string) {
  return db.select().from(rankSnapshots).where(eq(rankSnapshots.runId, runId));
}
