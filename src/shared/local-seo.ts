import {
  autumnSeoDataCreditsToUsd,
  creditsForProviderUsd,
  roundUsdForBilling,
} from "@/shared/billing";
import { type DistanceUnit, formatDistance } from "@/shared/distance-unit";
import { MAX_TASKS_PER_POST } from "@/shared/rank-tracking";

export enum LocalScanStatus {
  Queued = "queued",
  Running = "running",
  Completed = "completed",
  Partial = "partial",
  Failed = "failed",
}

export enum LocalPointStatus {
  Pending = "pending",
  Completed = "completed",
  Failed = "failed",
}

export enum LocalCheckTrigger {
  Manual = "manual",
  Scheduled = "scheduled",
}

export type LocalScheduleInterval = "daily" | "weekly" | "monthly" | "manual";

export type LocalSkipReason =
  | "plan_required"
  | "no_keywords"
  | "insufficient_credits";

export const LOCAL_RANK_DEPTH = 20;

/** DataForSEO Maps live search raw USD (depth <= 100). */
export const LOCAL_SERP_LIVE_USD = 0.002;

/** DataForSEO Maps standard-queue task_post raw USD (priority 1, depth <= 100). */
export const LOCAL_SERP_STANDARD_TASK_USD = 0.0006;

/** Live manual check cost: each point is billed as its own search call. */
export function estimateLocalLiveCheckCost(searches: number) {
  const costCredits = searches * creditsForProviderUsd(LOCAL_SERP_LIVE_USD);
  return {
    costCredits,
    costUsd: autumnSeoDataCreditsToUsd(costCredits),
    rawUsd: roundUsdForBilling(searches * LOCAL_SERP_LIVE_USD),
  };
}

/**
 * Scheduled check cost on DataForSEO's standard queue: tasks post in batches
 * of MAX_TASKS_PER_POST, each metered independently.
 */
export function estimateLocalScheduledCheckCost(searches: number) {
  let costCredits = 0;
  let rawUsd = 0;
  for (let offset = 0; offset < searches; offset += MAX_TASKS_PER_POST) {
    const batch = Math.min(MAX_TASKS_PER_POST, searches - offset);
    const batchRawUsd = batch * LOCAL_SERP_STANDARD_TASK_USD;
    rawUsd += batchRawUsd;
    costCredits += creditsForProviderUsd(batchRawUsd);
  }
  return {
    costCredits,
    costUsd: autumnSeoDataCreditsToUsd(costCredits),
    rawUsd: roundUsdForBilling(rawUsd),
  };
}

export function isLocalScanActive(status: LocalScanStatus) {
  return (
    status === LocalScanStatus.Queued || status === LocalScanStatus.Running
  );
}

export type LocalGridPoint = {
  row: number;
  col: number;
  latitude: number;
  longitude: number;
};

/**
 * Keep the same viewport at every point, wide enough for the grid spacing.
 *
 * Without an explicit zoom DataForSEO infers one per coordinate, which yields
 * "No Search Results" for some points and makes ranks incomparable across the
 * grid. A fixed zoom fails the other way: a mobile viewport at zoom 14 spans
 * only ~±1.5 km east-west at mid latitudes, so a business one 2-3 km grid step
 * to the side falls outside the viewport and reads as "not ranked". A world
 * tile is 40075·cos(lat)/2^z km wide and a portrait viewport ~1.5 tiles, so
 * the largest zoom whose viewport still spans ~1.25× the spacing is
 * log2(24045·cos(lat)/spacing).
 */
export function localGridZoom(spacingKm: number, latitude: number) {
  const cosine = Math.max(Math.abs(Math.cos((latitude * Math.PI) / 180)), 0.01);
  return Math.min(
    18,
    Math.max(4, Math.floor(Math.log2((24045 * cosine) / spacingKm))),
  );
}

/** The grid as a customer reads it, e.g. "9 points across 4 km". */
export function localAreaLabel(
  grid: { gridSize: number; spacingKm: number },
  unit: DistanceUnit,
) {
  return `${grid.gridSize * grid.gridSize} points across ${formatDistance((grid.gridSize - 1) * grid.spacingKm, unit)}`;
}

const KM_PER_LATITUDE_DEGREE = 110.574;
function kmPerLongitudeDegree(latitude: number) {
  return (
    111.32 * Math.max(Math.abs(Math.cos((latitude * Math.PI) / 180)), 0.01)
  );
}

/** Row zero is the northern edge; points are in row-major order. */
export function buildLocalGrid(
  center: { latitude: number; longitude: number },
  gridSize: number,
  spacingKm: number,
): LocalGridPoint[] {
  const middle = (gridSize - 1) / 2;
  const latitudeStep = spacingKm / KM_PER_LATITUDE_DEGREE;
  const longitudeStep = spacingKm / kmPerLongitudeDegree(center.latitude);
  return Array.from({ length: gridSize * gridSize }, (_, index) => {
    const row = Math.floor(index / gridSize);
    const col = index % gridSize;
    return {
      row,
      col,
      latitude: Number(
        (center.latitude + (middle - row) * latitudeStep).toFixed(7),
      ),
      longitude: Number(
        (center.longitude + (col - middle) * longitudeStep).toFixed(7),
      ),
    };
  });
}

/**
 * How far north and east of the grid's center a point is, in km. Read from the
 * point's own coordinates, so a saved check stays right after the tracker's
 * area changes.
 */
export function localPointOffsetKm(
  center: { latitude: number; longitude: number },
  point: { latitude: number; longitude: number },
) {
  const north = (point.latitude - center.latitude) * KM_PER_LATITUDE_DEGREE;
  const east =
    (point.longitude - center.longitude) *
    kmPerLongitudeDegree(center.latitude);
  return { north: Number(north.toFixed(2)), east: Number(east.toFixed(2)) };
}

type RankedPoint = {
  status: LocalPointStatus;
  rank: number | null;
  resultsCount: number | null;
};

export function localPointLabel(point: RankedPoint) {
  if (point.status === LocalPointStatus.Pending) return "Pending";
  if (point.status === LocalPointStatus.Failed) return "Search failed";
  if (point.rank != null) return `#${point.rank}`;
  return (point.resultsCount ?? 0) >= LOCAL_RANK_DEPTH
    ? "Not in returned top 20"
    : `Not found · ${point.resultsCount ?? 0} listings returned`;
}
