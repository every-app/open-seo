import { clampSerpDepth } from "@/server/lib/serp-results";
import { and, asc, eq, inArray, isNull, lte, max, ne, sql } from "drizzle-orm";
import type { InferInsertModel } from "drizzle-orm";
import { db } from "@/db";
import {
  rankTrackingConfigs,
  rankCheckRuns,
  rankTrackingKeywords,
  projects,
} from "@/db/schema";
import { AppError } from "@/server/lib/errors";
import { runBatch } from "@/db/runBatch";
import type { RankTrackingSkipReason } from "@/shared/rank-tracking";
import {
  keywordInsertStatements,
  getKeywordsForConfig,
  getTopKeywordsForProject,
  addKeywordsToConfig,
  removeKeywordsFromConfig,
  setKeywordsPinned,
  updateKeywordMetrics,
  getKeywordCountsForConfigs,
} from "./keywordQueries";
import {
  getLatestSnapshotsForKeywords,
  getBestPositionsForKeywords,
  getSnapshotsBeforeDate,
  getEarliestSnapshotsForKeywords,
  getEarliestSnapshotsSince,
  getKeywordHistory,
  getConfigTrend,
  getPositionMatrix,
} from "./snapshotQueries";
import {
  tryCreateRun,
  updateRun,
  getRunById,
  getLatestRunForConfig,
  getActiveRunForConfig,
  getConfigIdsWithActiveRun,
  getTaskUnitsInFlight,
  insertSnapshots,
  upsertSnapshots,
  updateSnapshotUrls,
  deleteNotFoundSnapshots,
  getSnapshotsForRun,
} from "./runQueries";

// ---------------------------------------------------------------------------
// Config CRUD
// ---------------------------------------------------------------------------

async function getConfigsForProject(projectId: string) {
  const configs = await db
    .select()
    .from(rankTrackingConfigs)
    .where(
      and(
        eq(rankTrackingConfigs.projectId, projectId),
        eq(rankTrackingConfigs.isActive, true),
      ),
    )
    .orderBy(rankTrackingConfigs.createdAt);
  return configs.map((config) => ({
    ...config,
    serpDepth: clampSerpDepth(config.serpDepth),
  }));
}

async function getConfigById({
  configId,
  projectId,
}: {
  configId: string;
  projectId: string;
}) {
  const rows = await db
    .select()
    .from(rankTrackingConfigs)
    .where(
      and(
        eq(rankTrackingConfigs.id, configId),
        eq(rankTrackingConfigs.projectId, projectId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

// Read the retained keywords with the config and compare them in the write.
// A single bind covers up to 5,000 UUIDs without exceeding D1's parameter limit.
const keywordIds = sql<string>`coalesce(string_agg(${rankTrackingKeywords.id}, ',' order by ${rankTrackingKeywords.id}), '')`;

async function getConfigByProjectDomainMarket(
  projectId: string,
  domain: string,
  locationCode: number,
  languageCode: string,
  locationName: string | null,
) {
  const rows = await db
    .select({
      id: rankTrackingConfigs.id,
      isActive: rankTrackingConfigs.isActive,
      keywordIds,
    })
    .from(rankTrackingConfigs)
    .leftJoin(
      rankTrackingKeywords,
      eq(rankTrackingKeywords.configId, rankTrackingConfigs.id),
    )
    .where(
      and(
        eq(rankTrackingConfigs.projectId, projectId),
        eq(rankTrackingConfigs.domain, domain),
        eq(rankTrackingConfigs.locationCode, locationCode),
        eq(rankTrackingConfigs.languageCode, languageCode),
        // National (NULL) and per-city configs are distinct rows — mirrors
        // the partial unique indexes, so a national config and any number of
        // city configs can coexist for the same domain.
        locationName === null
          ? isNull(rankTrackingConfigs.locationName)
          : eq(rankTrackingConfigs.locationName, locationName),
      ),
    )
    .groupBy(rankTrackingConfigs.id, rankTrackingConfigs.isActive)
    .limit(1);
  return rows[0] ?? null;
}

async function createConfig(
  data: InferInsertModel<typeof rankTrackingConfigs>,
) {
  await db.insert(rankTrackingConfigs).values(data);
}

async function createConfigWithKeywords(
  data: InferInsertModel<typeof rankTrackingConfigs>,
  keywords: (typeof rankTrackingKeywords.$inferInsert)[],
) {
  await runBatch((tx) => [
    tx.insert(rankTrackingConfigs).values(data),
    ...keywordInsertStatements(tx, keywords),
  ]);
}

async function updateConfig(
  configId: string,
  projectId: string,
  data: Partial<InferInsertModel<typeof rankTrackingConfigs>> & {
    reactivation?: { domain: string; keywordIds: string };
  },
) {
  const { reactivation, ...updates } = data;
  const query = db
    .update(rankTrackingConfigs)
    .set(updates)
    .where(
      and(
        eq(rankTrackingConfigs.id, configId),
        eq(rankTrackingConfigs.projectId, projectId),
        reactivation &&
          and(
            eq(rankTrackingConfigs.domain, reactivation.domain),
            eq(rankTrackingConfigs.isActive, false),
            sql`(select ${keywordIds} from ${rankTrackingKeywords}
            where ${rankTrackingKeywords.configId} = ${configId}) = ${reactivation.keywordIds}`,
          ),
      ),
    );
  if (!reactivation) {
    await query;
    return;
  }
  const changed = await query.returning({ id: rankTrackingConfigs.id });
  if (!changed.length)
    throw new AppError(
      "CONFLICT",
      "The tracker changed during reactivation. Refresh the tracker and try again.",
    );
}

async function reactivateConfigWithKeywords(
  configId: string,
  projectId: string,
  data: Partial<InferInsertModel<typeof rankTrackingConfigs>>,
  keywords: (typeof rankTrackingKeywords.$inferInsert)[],
) {
  await runBatch((tx) => [
    tx
      .update(rankTrackingConfigs)
      .set(data)
      .where(
        and(
          eq(rankTrackingConfigs.id, configId),
          eq(rankTrackingConfigs.projectId, projectId),
        ),
      ),
    ...keywordInsertStatements(tx, keywords),
  ]);
}

// Caps per-tick loop work (claims, per-org plan checks) against the cron
// wall clock; paid-heavy ticks are stopped earlier by the unit budget and
// slow ticks by TICK_DEADLINE_MS in scheduledRankChecks.ts.
const DUE_CONFIGS_PER_TICK = 500;

async function getDueConfigsWithOrganization(nowIso: string) {
  return (
    db
      .select({
        id: rankTrackingConfigs.id,
        projectId: rankTrackingConfigs.projectId,
        domain: rankTrackingConfigs.domain,
        locationCode: rankTrackingConfigs.locationCode,
        languageCode: rankTrackingConfigs.languageCode,
        locationName: rankTrackingConfigs.locationName,
        devices: rankTrackingConfigs.devices,
        serpDepth: rankTrackingConfigs.serpDepth,
        scheduleInterval: rankTrackingConfigs.scheduleInterval,
        nextCheckAt: rankTrackingConfigs.nextCheckAt,
        organizationId: projects.organizationId,
      })
      .from(rankTrackingConfigs)
      .innerJoin(projects, eq(rankTrackingConfigs.projectId, projects.id))
      .where(
        and(
          eq(rankTrackingConfigs.isActive, true),
          // A manual config can keep a stale non-null next_check_at; without this
          // it would be selected every tick and never advanced.
          ne(rankTrackingConfigs.scheduleInterval, "manual"),
          lte(rankTrackingConfigs.nextCheckAt, nowIso),
          isNull(projects.archivedAt),
        ),
      )
      // Oldest first so a large backlog drains in order instead of the same
      // arbitrary rows filling every batch. `lte` already excludes NULL, so both
      // ordering columns are non-null and SQLite/Postgres agree.
      .orderBy(
        asc(rankTrackingConfigs.nextCheckAt),
        asc(rankTrackingConfigs.id),
      )
      .limit(DUE_CONFIGS_PER_TICK)
  );
}

/**
 * Conditionally advance a due config's schedule, returning false when the
 * config changed underneath us (manual edit, deactivation).
 *
 * `next_check_at` equality is the compare-and-set token. `schedule_interval` is
 * deliberately absent from the predicate: every schedule edit rewrites
 * `next_check_at` (updateConfig recomputes it, or nulls it for "manual"), so
 * the timestamp check already detects interval changes.
 *
 * `lastSkipReason` is written only when the caller passes it — the restore
 * path omits it so it can't clobber a reason the blocking run just wrote.
 */
async function claimDueConfig(input: {
  configId: string;
  projectId: string;
  observedNextCheckAt: string;
  nextCheckAt: string;
  lastSkipReason?: RankTrackingSkipReason | null;
}): Promise<boolean> {
  const claimed = await db
    .update(rankTrackingConfigs)
    .set({
      nextCheckAt: input.nextCheckAt,
      ...(input.lastSkipReason !== undefined && {
        lastSkipReason: input.lastSkipReason,
      }),
    })
    .where(
      and(
        eq(rankTrackingConfigs.id, input.configId),
        eq(rankTrackingConfigs.projectId, input.projectId),
        eq(rankTrackingConfigs.isActive, true),
        eq(rankTrackingConfigs.nextCheckAt, input.observedNextCheckAt),
      ),
    )
    .returning({ id: rankTrackingConfigs.id });
  return claimed.length > 0;
}

async function getConfigSummaries(projectId: string) {
  const configs = await getConfigsForProject(projectId);
  if (configs.length === 0) return [];

  const kwCountMap = await getKeywordCountsForConfigs(configs.map((c) => c.id));

  // Subquery: latest startedAt per config
  const latestStarted = db
    .select({
      configId: rankCheckRuns.configId,
      maxStartedAt: max(rankCheckRuns.startedAt).as("maxStartedAt"),
    })
    .from(rankCheckRuns)
    .where(
      inArray(
        rankCheckRuns.configId,
        configs.map((c) => c.id),
      ),
    )
    .groupBy(rankCheckRuns.configId)
    .as("latestStarted");

  // Join back to get completedAt + errorMessage for each config's latest run
  const latestRuns = await db
    .select({
      configId: rankCheckRuns.configId,
      status: rankCheckRuns.status,
      completedAt: rankCheckRuns.completedAt,
      errorMessage: rankCheckRuns.errorMessage,
    })
    .from(rankCheckRuns)
    .innerJoin(
      latestStarted,
      and(
        eq(rankCheckRuns.configId, latestStarted.configId),
        eq(rankCheckRuns.startedAt, latestStarted.maxStartedAt),
      ),
    );

  const latestRunMap = new Map(latestRuns.map((run) => [run.configId, run]));

  return configs.map((config) => {
    const latestRun = latestRunMap.get(config.id);
    return {
      ...config,
      keywordCount: kwCountMap.get(config.id) ?? 0,
      lastRunCompletedAt: latestRun?.completedAt ?? null,
      // A finished run only has an error message when it failed or was partial.
      lastRunIncomplete: Boolean(latestRun?.errorMessage),
      checkRunning:
        latestRun?.status === "pending" || latestRun?.status === "running",
    };
  });
}

export const RankTrackingRepository = {
  getConfigsForProject,
  getConfigById,
  getConfigByProjectDomainMarket,
  createConfig,
  createConfigWithKeywords,
  updateConfig,
  reactivateConfigWithKeywords,
  getDueConfigsWithOrganization,
  claimDueConfig,
  tryCreateRun,
  updateRun,
  getRunById,
  getLatestRunForConfig,
  getActiveRunForConfig,
  getConfigIdsWithActiveRun,
  getTaskUnitsInFlight,
  insertSnapshots,
  upsertSnapshots,
  updateSnapshotUrls,
  deleteNotFoundSnapshots,
  getSnapshotsForRun,
  getKeywordsForConfig,
  getTopKeywordsForProject,
  addKeywordsToConfig,
  removeKeywordsFromConfig,
  setKeywordsPinned,
  updateKeywordMetrics,
  getKeywordCountsForConfigs,
  getConfigSummaries,
  getLatestSnapshotsForKeywords,
  getBestPositionsForKeywords,
  getSnapshotsBeforeDate,
  getEarliestSnapshotsForKeywords,
  getEarliestSnapshotsSince,
  getKeywordHistory,
  getConfigTrend,
  getPositionMatrix,
};
