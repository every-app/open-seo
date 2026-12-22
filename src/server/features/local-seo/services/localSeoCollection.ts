import { z } from "zod";
import {
  createDataforseoClient,
  fetchLocalSerpTaskResult,
} from "@/server/lib/dataforseo";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { AppError, describeError } from "@/server/lib/errors";
import {
  buildLocalGrid,
  isLocalScanActive,
  localGridZoom,
  LOCAL_RANK_DEPTH,
  type LocalCheckTrigger,
  LocalPointStatus,
  LocalScanStatus,
} from "@/shared/local-seo";
import {
  LocalSeoRepository as repo,
  type LocalCheckRow,
  type LocalPointRow,
  type LocalTrackerRow,
} from "../repositories/LocalSeoRepository";
import { failPointsByIds } from "../repositories/localScheduleQueries";

const resultSchema = z.object({
  title: z.string(),
  cid: z.string().nullish(),
  place_id: z.string().nullish(),
  address: z.string().nullish(),
  rank_absolute: z.number().int().positive().nullish(),
  rank_group: z.number().int().positive().nullish(),
  rating: z
    .object({
      value: z.number().nullish(),
      votes_count: z.number().int().nullish(),
    })
    .nullish(),
});

const SEARCH_FAILED = "The search provider could not complete this point.";
const POINT_TIMEOUT_ERROR =
  "This point did not finish in time. The search may still have used credits.";

/** Builds the check, per-keyword scan, and grid-point rows for a new check. */
export function buildLocalCheckPayload(
  projectId: string,
  tracker: LocalTrackerRow,
  keywords: { id: string }[],
  checkId: string,
  trigger: LocalCheckTrigger,
) {
  const check: LocalCheckRow = {
    id: checkId,
    projectId,
    trackerId: tracker.id,
    trigger,
    status: LocalScanStatus.Queued,
    error: null,
    createdAt: new Date().toISOString(),
    completedAt: null,
  };
  const scans = keywords.map((keyword) => ({
    id: crypto.randomUUID(),
    checkId: check.id,
    projectId,
    trackerId: tracker.id,
    keywordId: keyword.id,
    status: check.status,
    error: null,
    createdAt: check.createdAt,
    completedAt: null,
  }));
  const points = scans.flatMap((scan) =>
    buildLocalGrid(tracker, tracker.gridSize, tracker.spacingKm).map(
      (point) => ({
        id: crypto.randomUUID(),
        scanId: scan.id,
        ...point,
        status: LocalPointStatus.Pending,
      }),
    ),
  );
  return { check, scans, points };
}

/** The live Maps search for one grid point. */
function localPointSearch(
  tracker: LocalTrackerRow,
  keyword: string,
  point: { latitude: number; longitude: number },
) {
  const zoom = localGridZoom(tracker, tracker.latitude);
  return {
    keyword,
    locationCoordinate: `${point.latitude},${point.longitude},${zoom}z`,
    languageCode: tracker.languageCode,
    searchType: "maps" as const,
    device: "mobile" as const,
    depth: LOCAL_RANK_DEPTH,
    searchPlaces: false,
  };
}

export async function prepareLocalCheck(projectId: string, checkId: string) {
  const check = await repo.getCheck(projectId, checkId);
  if (!check || !isLocalScanActive(check.status))
    throw new AppError(
      "VALIDATION_ERROR",
      "This check is no longer available.",
    );
  // Archived keywords are included: a keyword removed after the check
  // started is still searched as queued.
  const [tracker, keywords, scans] = await Promise.all([
    repo.getTracker(projectId, check.trackerId),
    repo.getKeywords(check.trackerId, true),
    repo.getScansForCheck(projectId, checkId),
  ]);
  if (!tracker)
    throw new AppError(
      "VALIDATION_ERROR",
      "The scan configuration is no longer available.",
    );
  const plans = await Promise.all(
    scans.map(async (scan) => {
      const keyword = keywords.find((row) => row.id === scan.keywordId);
      if (!keyword)
        throw new AppError(
          "VALIDATION_ERROR",
          "The scan configuration is no longer available.",
        );
      await repo.updateScan(projectId, scan.id, {
        status: LocalScanStatus.Running,
      });
      return {
        scanId: scan.id,
        tracker,
        keyword: keyword.keyword,
        points: await repo.getPoints(scan.id),
      };
    }),
  );
  await repo.updateCheck(projectId, checkId, {
    status: LocalScanStatus.Running,
  });
  return { trigger: check.trigger, tracker, plans };
}

type LocalScanPlan = Awaited<
  ReturnType<typeof prepareLocalCheck>
>["plans"][number];

export type LocalQueuedPoint = {
  pointId: string;
  scanId: string;
  keyword: string;
  latitude: number;
  longitude: number;
};

export type LocalPendingTask = {
  pointId: string;
  scanId: string;
  taskId: string;
};

const COLLECT_WAVE_SIZE = 6;

/** Runs one paid live search per point and saves each point as it returns. */
export async function searchLocalPoints(
  plan: LocalScanPlan,
  points: LocalPointRow[],
  customer: BillingCustomerContext,
) {
  const outcomes = await createDataforseoClient(customer).serp.localBatch(
    points.map((point) => localPointSearch(plan.tracker, plan.keyword, point)),
  );
  await Promise.all(
    outcomes.map((outcome, index) => {
      const point = points[index];
      // One unusable point must not discard the batch's other paid results.
      const saved =
        outcome.status === "fulfilled"
          ? savePointResults(plan.tracker, point, outcome.value)
          : Promise.reject(outcome.reason);
      return saved.catch((error: unknown) => {
        console.warn(`[local-seo] point ${point.id} failed:`, error);
        return repo.failPoint(point.id, SEARCH_FAILED);
      });
    }),
  );
}

export type LocalQueuedPostResult =
  | {
      status: "ok";
      tasks: LocalPendingTask[];
      rejectedPointIds: string[];
    }
  | { status: "insufficient_credits" };

/**
 * Posts one standard-queue batch of Maps tasks (up to 100 points across
 * keywords) for a scheduled check. Performs no DB writes so a transient DB
 * error can never discard paid task IDs; callers mark `rejectedPointIds` in a
 * separate retryable step. Returns a typed credit refusal before the Workflow
 * step boundary can strip the error code.
 */
export async function postLocalQueuedBatch(
  tracker: LocalTrackerRow,
  points: LocalQueuedPoint[],
  customer: BillingCustomerContext,
): Promise<LocalQueuedPostResult> {
  if (points.length === 0) {
    return { status: "ok", tasks: [], rejectedPointIds: [] };
  }
  const zoom = localGridZoom(tracker, tracker.latitude);
  let posted;
  try {
    posted = await createDataforseoClient(customer).serp.localRankCheckTaskPost(
      {
        tasks: points.map((point) => ({
          tag: point.pointId,
          keyword: point.keyword,
          locationCoordinate: `${point.latitude},${point.longitude},${zoom}z`,
        })),
        languageCode: tracker.languageCode,
        device: "mobile",
        depth: LOCAL_RANK_DEPTH,
      },
    );
  } catch (error) {
    if (error instanceof AppError && error.code === "INSUFFICIENT_CREDITS") {
      return { status: "insufficient_credits" };
    }
    throw error;
  }
  const scanIdByPoint = new Map(
    points.map((point) => [point.pointId, point.scanId]),
  );
  const accepted = new Set(posted.map((entry) => entry.tag));
  const rejectedPointIds = points
    .filter((point) => !accepted.has(point.pointId))
    .map((point) => point.pointId);
  const tasks = posted.flatMap((entry) => {
    const scanId = scanIdByPoint.get(entry.tag);
    return scanId ? [{ pointId: entry.tag, scanId, taskId: entry.taskId }] : [];
  });
  return { status: "ok", tasks, rejectedPointIds };
}

/**
 * Polls pending standard-queue Maps tasks in waves of six, saving completed
 * points and returning the tasks still in progress.
 */
export async function collectLocalQueuedRound(
  tracker: LocalTrackerRow,
  tasks: LocalPendingTask[],
): Promise<LocalPendingTask[]> {
  // A timed-out step can already have committed individual points.
  const pendingIds = await repo.getPendingPointIds(
    tasks.map((task) => task.pointId),
  );
  const pending = tasks.filter((task) => pendingIds.has(task.pointId));
  const remaining: LocalPendingTask[] = [];
  for (let offset = 0; offset < pending.length; offset += COLLECT_WAVE_SIZE) {
    const wave = pending.slice(offset, offset + COLLECT_WAVE_SIZE);
    const results = await Promise.all(
      wave.map(async (task): Promise<LocalPendingTask | null> => {
        let outcome;
        try {
          outcome = await fetchLocalSerpTaskResult(task.taskId, {
            maxServerErrorRetries: 0,
          });
        } catch (error) {
          console.warn(
            `[local-seo] queued task ${task.taskId} read failed: ${describeError(error)}`,
          );
          return task;
        }
        if (outcome.status === "pending") return task;
        if (outcome.status === "failed") {
          await repo.failPoint(task.pointId, SEARCH_FAILED);
          return null;
        }
        try {
          await savePointResults(
            tracker,
            { id: task.pointId, scanId: task.scanId },
            outcome.items,
          );
        } catch (error) {
          console.warn(`[local-seo] point ${task.pointId} save failed:`, error);
          await repo.failPoint(task.pointId, SEARCH_FAILED);
        }
        return null;
      }),
    );
    for (const task of results) {
      if (task) remaining.push(task);
    }
  }
  return remaining;
}

export async function failLocalPoints(
  points: { id: string }[],
  error = SEARCH_FAILED,
) {
  await failPointsByIds(
    points.map((point) => point.id),
    error,
  );
}

async function savePointResults(
  tracker: LocalTrackerRow,
  point: Pick<LocalPointRow, "id" | "scanId">,
  items: Record<string, unknown>[],
) {
  const parsedRows = items.map((item, index) => {
    const row = resultSchema.parse(item);
    const rank = row.rank_absolute ?? row.rank_group ?? index + 1;
    const identity = row.cid
      ? `cid:${row.cid}`
      : row.place_id
        ? `place:${row.place_id}`
        : `point:${point.id}:${rank}`;
    return {
      id: `${point.scanId}:${identity}`,
      scanId: point.scanId,
      identity,
      title: row.title,
      cid: row.cid ?? null,
      placeId: row.place_id ?? null,
      address: row.address ?? null,
      rating: row.rating?.value ?? null,
      reviews: row.rating?.votes_count ?? null,
      rank,
    };
  });
  const rows = parsedRows.filter(
    (row, index) =>
      parsedRows.findIndex((other) => other.identity === row.identity) ===
      index,
  );
  const target = rows.find(
    (row) =>
      (tracker.cid != null && row.cid === tracker.cid) ||
      (tracker.placeId != null && row.placeId === tracker.placeId),
  );
  await repo.savePoint(
    point,
    rows,
    rows.map((row) => ({ businessId: row.id, rank: row.rank })),
    target?.rank ?? null,
    items.length,
  );
}

async function finalizeLocalScan(
  projectId: string,
  scanId: string,
  error?: string,
  preservePendingTimeout = false,
) {
  await repo.failPendingPoints(
    scanId,
    preservePendingTimeout
      ? POINT_TIMEOUT_ERROR
      : (error ?? POINT_TIMEOUT_ERROR),
  );
  const points = await repo.getPoints(scanId);
  const completed = points.filter(
    (p) => p.status === LocalPointStatus.Completed,
  ).length;
  const allCompleted = completed === points.length && completed > 0;
  const scanError = allCompleted
    ? null
    : preservePendingTimeout
      ? points.some((point) => point.error === error)
        ? (error ?? null)
        : null
      : (error ?? null);
  await repo.updateScan(projectId, scanId, {
    status: allCompleted
      ? LocalScanStatus.Completed
      : completed > 0
        ? LocalScanStatus.Partial
        : LocalScanStatus.Failed,
    error: scanError,
    completedAt: new Date().toISOString(),
  });
}

export async function finalizeLocalCheck(
  projectId: string,
  checkId: string,
  error?: string,
  options?: { preservePendingTimeout?: boolean },
) {
  const preservePendingTimeout = options?.preservePendingTimeout ?? false;
  let scans = await repo.getScansForCheck(projectId, checkId);
  for (const scan of scans) {
    if (isLocalScanActive(scan.status))
      await finalizeLocalScan(
        projectId,
        scan.id,
        error,
        preservePendingTimeout,
      );
  }
  scans = await repo.getScansForCheck(projectId, checkId);
  const completed = scans.filter(
    (scan) => scan.status === LocalScanStatus.Completed,
  ).length;
  const allCompleted = completed === scans.length && completed > 0;
  const hasResults = scans.some(
    (scan) =>
      scan.status === LocalScanStatus.Completed ||
      scan.status === LocalScanStatus.Partial,
  );
  await repo.updateCheck(projectId, checkId, {
    status: allCompleted
      ? LocalScanStatus.Completed
      : hasResults
        ? LocalScanStatus.Partial
        : LocalScanStatus.Failed,
    completedAt: new Date().toISOString(),
    error: allCompleted ? null : (error ?? null),
  });
}
