import { assertSerpLocationNameAccepted } from "@/server/lib/dataforseo/serp-location-validate";
import { AppError } from "@/server/lib/errors";
import {
  getIsoCountryCode,
  isSupportedLocationCode,
} from "@/shared/keyword-locations";
import type { RankTrackingConfig } from "@/types/schemas/rank-tracking";

/** Rejects an edit that would leave a tracker on a market it can't check. */
export async function assertUpdatedMarketAccepted(
  existing: Pick<
    RankTrackingConfig,
    "locationCode" | "languageCode" | "locationName"
  >,
  input: {
    locationCode?: number;
    languageCode?: string;
    locationName?: string | null;
  },
) {
  // Only a changed code: the edit form resends the saved one, and older
  // trackers hold a city's code, which still runs.
  if (
    input.locationCode !== undefined &&
    input.locationCode !== existing.locationCode &&
    !isSupportedLocationCode(input.locationCode)
  ) {
    throw new AppError("VALIDATION_ERROR", "Unsupported country");
  }

  // A location name is only valid together with its market, so re-check the
  // resulting (name, language, country) whenever any of the three changes.
  const marketChanged =
    input.locationName !== undefined ||
    input.locationCode !== undefined ||
    input.languageCode !== undefined;
  if (!marketChanged) return;
  const locationName =
    input.locationName === undefined
      ? existing.locationName
      : input.locationName;
  if (!locationName) return;
  await assertSerpLocationNameAccepted({
    locationName,
    languageCode: input.languageCode ?? existing.languageCode,
    countryCode: getIsoCountryCode(input.locationCode ?? existing.locationCode),
  });
}
