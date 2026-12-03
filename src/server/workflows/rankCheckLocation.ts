import type { WorkflowStep } from "cloudflare:workers";
import { failRunIfActive } from "@/server/features/rank-tracking/services/rankCheckRunGuards";
import { isSerpLocationCodeRejected } from "@/server/lib/dataforseo/serp-location-validate";
import { isSupportedLocationCode } from "@/shared/keyword-locations";
import { rankCheckUnsupportedLocationError } from "@/shared/rank-tracking";
import { pgStep } from "@/server/workflows/pgStep";

// The probe is free and failing the run is idempotent, so the step can repeat.
const STEP_CONFIG = {
  retries: { limit: 2, delay: "10 seconds" as const },
  timeout: "2 minutes" as const,
};

/**
 * Fails the run, and returns true, when DataForSEO has no Google results for
 * the tracker's location. It rejects every task of such a check, so the run
 * would post tasks and then end with no reason.
 *
 * A code outside our country list may still be a city, state or country
 * DataForSEO serves, so its free sandbox decides. A tracker with a location
 * name sends the name, not the code.
 */
export async function failRunOnUnsupportedLocation(
  step: WorkflowStep,
  input: {
    runId: string;
    locationCode: number;
    languageCode: string;
    locationName?: string;
  },
): Promise<boolean> {
  if (input.locationName || isSupportedLocationCode(input.locationCode)) {
    return false;
  }
  return pgStep(step, "check-location", STEP_CONFIG, async () => {
    const rejected = await isSerpLocationCodeRejected(
      input.locationCode,
      input.languageCode,
    );
    if (!rejected) return false;
    console.warn(
      `[rank-check] ${input.runId} not started: location_code ${input.locationCode} is not supported`,
    );
    await failRunIfActive(
      input.runId,
      rankCheckUnsupportedLocationError(input.locationCode),
    );
    return true;
  });
}
