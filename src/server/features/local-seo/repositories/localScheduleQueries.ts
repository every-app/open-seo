import { and, asc, eq, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { chunk } from "remeda";
import { db } from "@/db";
import {
  localRankKeywords,
  localRankPoints,
  localRankTrackers,
  projects,
} from "@/db/schema";
import { LocalPointStatus, type LocalSkipReason } from "@/shared/local-seo";

const DUE_TRACKERS_PER_TICK = 200;
const IN_CLAUSE_CHUNK = 80;

export async function listDueTrackersWithOrganization(nowIso: string) {
  return db
    .select({
      tracker: localRankTrackers,
      organizationId: projects.organizationId,
    })
    .from(localRankTrackers)
    .innerJoin(projects, eq(localRankTrackers.projectId, projects.id))
    .where(
      and(
        ne(localRankTrackers.scheduleInterval, "manual"),
        lte(localRankTrackers.nextCheckAt, nowIso),
        isNull(projects.archivedAt),
      ),
    )
    .orderBy(asc(localRankTrackers.nextCheckAt), asc(localRankTrackers.id))
    .limit(DUE_TRACKERS_PER_TICK);
}

/**
 * Conditionally advance a due tracker's schedule, returning false when the
 * tracker changed concurrently (schedule edit, manual toggle, deletion).
 * `lastSkipReason` is written only when passed so the restore path can't
 * overwrite a reason written by another path.
 */
export async function claimDueTracker(input: {
  trackerId: string;
  projectId: string;
  observedNextCheckAt: string;
  nextCheckAt: string;
  lastSkipReason?: LocalSkipReason | null;
}): Promise<boolean> {
  const claimed = await db
    .update(localRankTrackers)
    .set({
      nextCheckAt: input.nextCheckAt,
      ...(input.lastSkipReason !== undefined && {
        lastSkipReason: input.lastSkipReason,
      }),
    })
    .where(
      and(
        eq(localRankTrackers.id, input.trackerId),
        eq(localRankTrackers.projectId, input.projectId),
        ne(localRankTrackers.scheduleInterval, "manual"),
        eq(localRankTrackers.nextCheckAt, input.observedNextCheckAt),
      ),
    )
    .returning({ id: localRankTrackers.id });
  return claimed.length > 0;
}

export async function getKeywordCountsForTrackers(
  trackerIds: string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const ids of chunk(trackerIds, IN_CLAUSE_CHUNK)) {
    const rows = await db
      .select({
        trackerId: localRankKeywords.trackerId,
        count: sql<number>`count(*)`.mapWith(Number),
      })
      .from(localRankKeywords)
      .where(
        and(
          inArray(localRankKeywords.trackerId, ids),
          isNull(localRankKeywords.archivedAt),
        ),
      )
      .groupBy(localRankKeywords.trackerId);
    for (const row of rows) counts.set(row.trackerId, row.count);
  }
  return counts;
}

/** Marks pending points failed in bounded IN-clause updates (safe for D1 bind limits). */
export async function failPointsByIds(pointIds: string[], error: string) {
  for (const ids of chunk(pointIds, IN_CLAUSE_CHUNK)) {
    await db
      .update(localRankPoints)
      .set({ status: LocalPointStatus.Failed, error })
      .where(
        and(
          inArray(localRankPoints.id, ids),
          eq(localRankPoints.status, LocalPointStatus.Pending),
        ),
      );
  }
}

/** Records a skip reason only while the tracker is still scheduled. */
export async function recordScheduledSkipReason(
  projectId: string,
  trackerId: string,
  reason: LocalSkipReason,
) {
  await db
    .update(localRankTrackers)
    .set({ lastSkipReason: reason })
    .where(
      and(
        eq(localRankTrackers.projectId, projectId),
        eq(localRankTrackers.id, trackerId),
        ne(localRankTrackers.scheduleInterval, "manual"),
      ),
    );
}
