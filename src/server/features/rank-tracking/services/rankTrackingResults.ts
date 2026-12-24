import type { z } from "zod";
import { comparablePreviousPosition } from "@/shared/rank-tracking";
import { RankTrackingRepository } from "@/server/features/rank-tracking/repositories/RankTrackingRepository";
import { toRankTrackingTimestamp } from "@/server/features/rank-tracking/rankTrackingTimestamps";
import { AppError } from "@/server/lib/errors";
import type { ComparePeriod } from "@/types/schemas/rank-tracking-search";
import type {
  getConfigTrendSchema,
  RankTrackingDeviceResult,
  RankTrackingRow,
} from "@/types/schemas/rank-tracking";

type SnapshotRow = Awaited<
  ReturnType<typeof RankTrackingRepository.getLatestSnapshotsForKeywords>
>[0];

const PERIOD_DAYS: Record<ComparePeriod, number> = {
  "1d": 1,
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

export async function getLatestResults(
  configId: string,
  projectId: string,
  comparePeriod: ComparePeriod = "7d",
  { activeOnly = false } = {},
): Promise<{
  rows: RankTrackingRow[];
  run: {
    id: string;
    lastCheckedAt: string | null;
    completedAt: string | null;
    status: "pending" | "running" | "completed" | "failed";
    errorMessage: string | null;
  } | null;
}> {
  const days = PERIOD_DAYS[comparePeriod];
  const targetDate = toRankTrackingTimestamp(
    new Date(Date.now() - days * 24 * 60 * 60 * 1000),
  );

  // Check the project before starting any reads keyed only by tracker ID.
  await requireConfig(configId, projectId, activeOnly);
  const [activeKeywords, currentSnapshots, comparisonSnapshots, latestRun] =
    await Promise.all([
      RankTrackingRepository.getKeywordsForConfig(configId),
      // Latest snapshot per keyword per device (across all completed runs)
      RankTrackingRepository.getLatestSnapshotsForKeywords(configId),
      // Comparison snapshots from before the target date
      RankTrackingRepository.getSnapshotsBeforeDate(configId, targetDate),
      RankTrackingRepository.getLatestRunForConfig(configId),
    ]);
  const previousPositions = new Map<string, number | null>();
  for (const snap of comparisonSnapshots) {
    previousPositions.set(
      `${snap.trackingKeywordId}:${snap.device}`,
      snap.position,
    );
  }

  // Fallback: for keyword+device combos with no comparison snapshot before
  // the target date, use the earliest available snapshot as a baseline.
  const missingKeywordIds: string[] = [];
  for (const snap of currentSnapshots) {
    const key = `${snap.trackingKeywordId}:${snap.device}`;
    if (!previousPositions.has(key)) {
      missingKeywordIds.push(snap.trackingKeywordId);
    }
  }

  if (missingKeywordIds.length > 0) {
    const uniqueMissingIds = [...new Set(missingKeywordIds)];
    const earliestSnapshots =
      await RankTrackingRepository.getEarliestSnapshotsForKeywords(
        configId,
        uniqueMissingIds,
      );
    for (const snap of earliestSnapshots) {
      const key = `${snap.trackingKeywordId}:${snap.device}`;
      if (!previousPositions.has(key)) {
        previousPositions.set(key, snap.position);
      }
    }
  }

  // Build result rows
  const rows = new Map<string, RankTrackingRow>(
    activeKeywords.map((keyword) => [
      keyword.id,
      {
        trackingKeywordId: keyword.id,
        keyword: keyword.keyword,
        matchCase: keyword.matchCase,
        pinned: keyword.pinnedAt !== null,
        searchVolume: keyword.searchVolume,
        keywordDifficulty: keyword.keywordDifficulty,
        cpc: keyword.cpc,
        desktop: createEmptyDeviceResult(
          previousPositions.get(`${keyword.id}:desktop`) ?? null,
        ),
        mobile: createEmptyDeviceResult(
          previousPositions.get(`${keyword.id}:mobile`) ?? null,
        ),
      },
    ]),
  );

  // Freshness comes from the newest snapshot regardless of which run wrote
  // it, so a newer failed run doesn't erase the date of the results shown.
  let latestStartedAt: string | null = null;

  for (const snapshot of currentSnapshots) {
    const row = rows.get(snapshot.trackingKeywordId);
    if (!row) continue;
    row[snapshot.device] = toDeviceResult(
      snapshot,
      previousPositions.get(
        `${snapshot.trackingKeywordId}:${snapshot.device}`,
      ) ?? null,
    );

    if (!latestStartedAt || snapshot.checkedAt > latestStartedAt) {
      latestStartedAt = snapshot.checkedAt;
    }
  }

  return {
    rows: [...rows.values()],
    run: latestRun
      ? {
          id: latestRun.id,
          // Snapshot-derived: a run that saved zero snapshots leaves this
          // null even though it finished, so read completedAt for the run.
          lastCheckedAt: latestStartedAt,
          completedAt: latestRun.completedAt,
          status: latestRun.status,
          // An active run's error is provisional: its retries may still check
          // those keywords, and finalize rewrites it when the run ends.
          errorMessage:
            latestRun.status === "completed" || latestRun.status === "failed"
              ? latestRun.errorMessage
              : null,
        }
      : null,
  };
}

function parseSerpFeatures(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    // ignore
  }
  return [];
}

function createEmptyDeviceResult(
  previousPosition: number | null,
): RankTrackingDeviceResult {
  return {
    position: null,
    previousPosition,
    rankingUrl: null,
    serpFeatures: [],
    checkedAt: null,
  };
}

function toDeviceResult(
  snapshot: SnapshotRow,
  previousPosition: number | null,
): RankTrackingDeviceResult {
  return {
    position: snapshot.position,
    previousPosition: comparablePreviousPosition(snapshot, previousPosition),
    rankingUrl: snapshot.url,
    serpFeatures: parseSerpFeatures(snapshot.serpFeatures),
    checkedAt: snapshot.checkedAt,
  };
}

export async function requireConfig(
  configId: string,
  projectId: string,
  activeOnly = false,
) {
  const config = await RankTrackingRepository.getConfigById({
    configId,
    projectId,
  });
  if (!config || (activeOnly && !config.isActive)) {
    throw new AppError("NOT_FOUND", "Rank tracking config not found");
  }
  return config;
}

export async function loadRankConfigTrend(
  data: z.infer<typeof getConfigTrendSchema>,
  { activeOnly = false } = {},
) {
  await requireConfig(data.configId, data.projectId, activeOnly);
  const rows = await RankTrackingRepository.getConfigTrend(
    data.configId,
    data.device,
    data.sinceDays,
  );
  // SQLite sum()/count() can return strings; coerce and derive "not ranking"
  // (position > 20 or null) as the remainder of the checked keywords, and
  // "not checked" (the check failed, so no row) as the remainder of the
  // run's keywords, so the buckets cover every tracked keyword.
  return rows.map((row) => {
    const top3 = Number(row.top3) || 0;
    const top4to10 = Number(row.top4to10) || 0;
    const top11to20 = Number(row.top11to20) || 0;
    const total = Number(row.total) || 0;
    return {
      runId: row.runId,
      checkedAt: row.checkedAt,
      top3,
      top4to10,
      top11to20,
      notRanking: Math.max(0, total - top3 - top4to10 - top11to20),
      notChecked: Math.max(0, row.keywordsTotal - total),
    };
  });
}
