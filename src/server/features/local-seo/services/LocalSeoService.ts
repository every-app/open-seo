import { env } from "cloudflare:workers";
import { z } from "zod";
import { createDataforseoClient } from "@/server/lib/dataforseo";
import {
  getOrCreateOrganizationCustomer,
  getUsageCreditsRemaining,
  type BillingCustomerContext,
} from "@/server/billing/subscription";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { AppError } from "@/server/lib/errors";
import { getGridCity, listTrackers, type TrackerReader } from "./gridLocation";
import {
  buildLocalGrid,
  estimateLocalLiveCheckCost,
  isLocalScanActive,
  LocalCheckTrigger,
} from "@/shared/local-seo";
import {
  localBusinessSchema,
  type createLocalTrackerSchema,
  type startLocalCheckSchema,
  type updateLocalKeywordsSchema,
  type updateLocalSettingsSchema,
} from "@/types/schemas/local-seo";
import {
  LocalSeoRepository as repo,
  type LocalCheckRow,
  type LocalTrackerRow,
  type LocalTrackerUpdates,
} from "../repositories/LocalSeoRepository";
import {
  buildLocalCheckPayload,
  finalizeLocalCheck,
} from "./localSeoCollection";
import { RankTrackingRepository } from "@/server/features/rank-tracking/repositories/RankTrackingRepository";
import { resolveNextCheckAt } from "@/server/features/rank-tracking/services/configSchedule";
import {
  isWorkflowActive,
  readWorkflowStatus,
  startWorkflow,
  STUCK_RUN_AFTER_MS,
  terminateStuckWorkflow,
} from "@/server/lib/startWorkflow";

// A Google Maps result. Ads and results without coordinates fail the parse
// and are left out.
const mapsListingSchema = z.object({
  type: z.literal("maps_search"),
  title: z.string(),
  cid: z.string().nullish(),
  place_id: z.string().nullish(),
  address: z.string().nullish(),
  latitude: z.number(),
  longitude: z.number(),
  category: z.string().nullish(),
  rating: z
    .object({
      value: z.number().nullish(),
      votes_count: z.number().nullish(),
    })
    .nullish(),
});

const LISTING_RESULTS = 20;
const STARTER_KEYWORDS = 5;

/** Up to five starter keywords: the project's top rank-tracking keywords,
 *  then the listing's primary Google category in any slots left. Additional
 *  categories are left out: owners list loosely related ones ("band",
 *  "art studio"). */
function starterKeywords(
  tracked: string[],
  category: string | null | undefined,
) {
  const keyword = category?.trim().toLowerCase();
  const fromCategory = keyword ? [keyword, `${keyword} near me`] : [];
  return [...new Set([...tracked, ...fromCategory])].slice(0, STARTER_KEYWORDS);
}

/** The Google Maps listings matching a business name in a city, so the user
 *  can pick their branch of a chain. */
async function lookupBusiness(
  projectId: string,
  query: string,
  locationName: string,
  languageCode: string,
  customer: BillingCustomerContext,
) {
  const [items, trackedKeywords] = await Promise.all([
    createDataforseoClient(customer).serp.local({
      keyword: query,
      locationName,
      languageCode,
      searchType: "maps",
      device: "desktop",
      depth: LISTING_RESULTS,
    }),
    RankTrackingRepository.getTopKeywordsForProject(
      projectId,
      STARTER_KEYWORDS,
    ),
  ]);
  return items.flatMap((item) => {
    const parsed = mapsListingSchema.safeParse(item);
    if (!parsed.success) return [];
    const row = parsed.data;
    return [
      {
        business: localBusinessSchema.parse({
          title: row.title,
          cid: row.cid ?? null,
          placeId: row.place_id ?? null,
          address: row.address ?? null,
          latitude: row.latitude,
          longitude: row.longitude,
        }),
        category: row.category ?? null,
        rating: row.rating?.value ?? null,
        reviews: row.rating?.votes_count ?? null,
        suggestedKeywords: starterKeywords(trackedKeywords, row.category),
      },
    ];
  });
}

async function requireTracker(projectId: string, trackerId: string) {
  const tracker = await repo.getTracker(projectId, trackerId);
  if (!tracker)
    throw new AppError(
      "VALIDATION_ERROR",
      "Local SEO tracker not found in this project.",
    );
  return tracker;
}

/** Validates generated coordinates before storing an unusable tracker. */
function requireGridOnMap(
  center: { latitude: number; longitude: number },
  gridSize: number,
  spacingKm: number,
) {
  for (const point of buildLocalGrid(center, gridSize, spacingKm)) {
    if (Math.abs(point.latitude) > 85 || Math.abs(point.longitude) > 180)
      throw new AppError(
        "VALIDATION_ERROR",
        "This grid extends beyond the map. Choose a smaller grid or spacing.",
      );
  }
}

async function createTracker(
  input: z.infer<typeof createLocalTrackerSchema>,
  languageCode: string,
) {
  const keywords = [...new Set(input.keywords)];
  const scheduleInterval = input.scheduleInterval ?? "manual";
  const nextCheckAt = resolveNextCheckAt(scheduleInterval, input.scheduleTime);
  const tracker = {
    id: crypto.randomUUID(),
    projectId: input.projectId,
    ...input.business,
    gridName: input.gridName || null,
    gridSize: input.gridSize,
    spacingKm: input.spacingKm,
    languageCode,
    scheduleInterval,
    nextCheckAt,
    lastSkipReason: null,
    createdAt: new Date().toISOString(),
  };
  requireGridOnMap(tracker, tracker.gridSize, tracker.spacingKm);
  await repo.createTracker(
    tracker,
    keywords.map((keyword) => ({
      id: crypto.randomUUID(),
      trackerId: tracker.id,
      keyword,
    })),
  );
  return tracker;
}

/** Matches the per-search credit holds a manual live check reserves. */
function checkCostCredits(tracker: LocalTrackerRow, keywords: number) {
  return estimateLocalLiveCheckCost(keywords * tracker.gridSize ** 2)
    .costCredits;
}

async function reconcileCheck(check: LocalCheckRow) {
  if (!isLocalScanActive(check.status)) return check;
  const status = await readWorkflowStatus(env.LOCAL_RANK_WORKFLOW, check.id);
  const ageMs = Date.now() - new Date(check.createdAt).getTime();
  // A failed lookup says nothing about the workflow: treat it as still active.
  if (status === null || (status !== "missing" && isWorkflowActive(status))) {
    // An instance can report "running" forever (a frozen step), which would
    // block the tracker for good. Past the stuck limit, stop it and finish.
    if (ageMs < STUCK_RUN_AFTER_MS) return check;
    await terminateStuckWorkflow(env.LOCAL_RANK_WORKFLOW, check.id);
  } else if (
    (status === "missing" || status.status === "unknown") &&
    ageMs < 60_000
  ) {
    // Startup and a missing workflow share this grace period.
    return check;
  }
  const error =
    "The check stopped before all results were saved. Completed points remain available; a new check uses credits.";
  await finalizeLocalCheck(check.projectId, check.id, error);
  return (await repo.getCheck(check.projectId, check.id)) ?? check;
}

async function getTracker(
  { projectId, userId }: TrackerReader,
  trackerId: string,
) {
  const tracker = await requireTracker(projectId, trackerId);
  const [keywords, checks, gridCity] = await Promise.all([
    repo.getKeywords(trackerId),
    repo.listChecks(projectId, trackerId),
    getGridCity(userId, tracker),
  ]);
  const reconciled = await Promise.all(checks.map(reconcileCheck));
  const checkIds = checks.map((check) => check.id);
  const [scans, summaries] = await Promise.all([
    repo.listScans(projectId, trackerId, checkIds),
    repo.getScanSummaries(projectId, trackerId, checkIds),
  ]);
  const summaryByScan = new Map(
    summaries.map((row) => [
      row.scanId,
      {
        total: row.total,
        completed: row.completed,
        found: row.found,
        top3: row.top3,
        top3Percent:
          row.total > 0 && row.completed === row.total
            ? Math.round((row.top3 / row.completed) * 100)
            : null,
        averageRank: row.found
          ? Number((row.rankTotal / row.found).toFixed(1))
          : null,
      },
    ]),
  );
  const searches = keywords.length * tracker.gridSize ** 2;
  const live = estimateLocalLiveCheckCost(searches);
  return {
    tracker: { ...tracker, gridCity },
    keywords,
    checks: reconciled,
    scans: scans.map((scan) => ({
      ...scan,
      summary: summaryByScan.get(scan.id),
    })),
    estimate: {
      costCredits: live.costCredits,
      costUsd: live.costUsd,
      keywords: keywords.length,
      points: tracker.gridSize ** 2,
      searches,
    },
  };
}

/** The tracker's check that is still running, per its workflow. */
export async function getRunningLocalCheck(
  projectId: string,
  trackerId: string,
) {
  const active = await repo.getActiveCheck(projectId, trackerId);
  return active && isLocalScanActive((await reconcileCheck(active)).status)
    ? active
    : null;
}

/** A running check reads the tracker and saves results under it, so changes
 *  to the tracker wait for the check to finish. */
async function requireIdleTracker(projectId: string, trackerId: string) {
  const tracker = await requireTracker(projectId, trackerId);
  if (await getRunningLocalCheck(projectId, trackerId))
    throw new AppError(
      "VALIDATION_ERROR",
      "Wait for the current check to finish before changing this business.",
    );
  return tracker;
}

/** In-flight checks use the area, but never read the name or schedule. */
async function updateSettings(
  input: z.infer<typeof updateLocalSettingsSchema>,
) {
  const { projectId, trackerId, area, schedule } = input;
  const tracker = area
    ? await requireIdleTracker(projectId, trackerId)
    : await requireTracker(projectId, trackerId);
  if (area) requireGridOnMap(area, area.gridSize, area.spacingKm);
  const updates: LocalTrackerUpdates = { ...area };
  if (input.gridName !== undefined) updates.gridName = input.gridName || null;
  if (schedule) {
    const { interval, time } = schedule;
    updates.scheduleInterval = interval;
    updates.lastSkipReason = null;
    if (time || interval !== tracker.scheduleInterval || !tracker.nextCheckAt)
      updates.nextCheckAt = resolveNextCheckAt(interval, time);
  }
  if (!(await repo.updateTrackerSettings(projectId, trackerId, updates)))
    throw new AppError(
      "VALIDATION_ERROR",
      "The tracker changed. Reload it and try again.",
    );
}

/**
 * Whether the tracker was deleted: false, with nothing deleted, while a check
 * is running. The list this is called from cannot know about the check, so it
 * gets an answer to explain instead of an error code.
 */
async function deleteTracker(projectId: string, trackerId: string) {
  await requireTracker(projectId, trackerId);
  if (await getRunningLocalCheck(projectId, trackerId)) return false;
  await repo.deleteTracker(projectId, trackerId);
  return true;
}

async function updateKeywords(
  input: z.infer<typeof updateLocalKeywordsSchema>,
) {
  const tracker = await requireIdleTracker(input.projectId, input.trackerId);
  const existing = await repo.getKeywords(input.trackerId, true);
  const keywords = [...new Set(input.keywords)];
  await repo.saveKeywords(
    input.trackerId,
    keywords.map((keyword) => ({
      id:
        existing.find((row) => row.keyword === keyword)?.id ??
        crypto.randomUUID(),
      trackerId: input.trackerId,
      keyword,
      archivedAt: null,
    })),
    existing
      .filter((row) => !row.archivedAt && !keywords.includes(row.keyword))
      .map((row) => row.id),
  );
  if (keywords.length > 0 && tracker.lastSkipReason === "no_keywords") {
    await repo.updateTrackerSettings(input.projectId, input.trackerId, {
      lastSkipReason: null,
    });
  }
}

async function startCheck(
  input: z.infer<typeof startLocalCheckSchema>,
  customer: BillingCustomerContext,
) {
  const tracker = await requireTracker(input.projectId, input.trackerId);
  const keywords = await repo.getKeywords(tracker.id);
  if (!keywords.length)
    throw new AppError(
      "VALIDATION_ERROR",
      "Add keywords before checking rankings.",
    );
  const existing = await repo.getCheck(input.projectId, input.requestId);
  if (existing) return existing;
  const active = await getRunningLocalCheck(input.projectId, tracker.id);
  if (active) return active;
  const costCredits = checkCostCredits(tracker, keywords.length);
  if (costCredits > input.maxCostCredits)
    throw new AppError(
      "VALIDATION_ERROR",
      "The check estimate changed. Review the new cost before checking rankings.",
    );
  if (await isHostedServerAuthMode()) {
    const { id } = await getOrCreateOrganizationCustomer(customer);
    const credits = await getUsageCreditsRemaining(id);
    if (
      Math.max(credits.monthlyRemaining, 0) +
        Math.max(credits.topupRemaining, 0) <
      costCredits
    )
      throw new AppError("INSUFFICIENT_CREDITS");
  }
  const { check, scans, points } = buildLocalCheckPayload(
    input.projectId,
    tracker,
    keywords,
    input.requestId,
    LocalCheckTrigger.Manual,
  );
  try {
    await repo.createCheck(check, scans, points);
  } catch (error) {
    const blocker = await repo.getActiveCheck(input.projectId, tracker.id);
    if (blocker) return blocker;
    throw error;
  }
  try {
    await startWorkflow(
      env.LOCAL_RANK_WORKFLOW,
      { id: check.id, params: { checkId: check.id, customer } },
      "local rank check",
    );
  } catch (error) {
    // Nothing paid is posted here; reconciliation fails the check later.
    console.error("[local-seo] workflow start failed:", error);
  }
  return check;
}

async function getScan(projectId: string, scanId: string) {
  const scan = await repo.getScan(projectId, scanId);
  if (!scan)
    throw new AppError(
      "VALIDATION_ERROR",
      "Local SEO scan not found in this project.",
    );
  const check = await repo.getCheck(projectId, scan.checkId);
  if (check) await reconcileCheck(check);
  // Every point's businesses come with the scan (at most 25 × 20 rows), so
  // switching points never waits on a request.
  const [points, results] = await Promise.all([
    repo.getPoints(scan.id),
    repo.getScanResults(projectId, scan.id),
  ]);
  return {
    scan: (await repo.getScan(projectId, scanId)) ?? scan,
    points,
    results,
  };
}

export const LocalSeoService = {
  listTrackers,
  lookupBusiness,
  createTracker,
  getTracker,
  updateSettings,
  deleteTracker,
  updateKeywords,
  startCheck,
  getScan,
  getScanPoints: repo.getPointsForScans,
};
