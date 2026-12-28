import { AppError } from "@/server/lib/errors";
import type { EnrichedKeyword } from "./helpers";

export type KeywordSource = "related" | "suggestions" | "ideas";
export type KeywordMode = "auto" | KeywordSource;
/**
 * Where research rows actually came from. "google_ads" is not requestable as
 * a mode (it's the automatic source for countries Labs doesn't support), and
 * "blended" is auto mode's suggestions + ideas mix.
 */
export type ResearchSource = KeywordSource | "google_ads" | "blended";

export const MIN_NON_SEED_FOR_AUTO = 5;

export function countNonSeedKeywords(
  rows: EnrichedKeyword[],
  seedKeyword: string,
): number {
  const normalizedSeed = seedKeyword.trim().toLowerCase();
  return rows.filter((row) => row.keyword !== normalizedSeed).length;
}

export function partialResult(
  error: unknown,
  source: "suggestions" | "ideas",
  rows: EnrichedKeyword[],
) {
  const timedOut =
    error instanceof Error && error.name === "DataForSEOTimeoutError";
  // Only HTTP 5xx responses get this code on the transport. Charged task
  // failures can share the code and must still surface as errors.
  const serverError =
    error instanceof AppError &&
    error.name === "DataForSEOHttpError" &&
    error.code === "UPSTREAM_UNAVAILABLE";
  if (!rows.length || !(timedOut || serverError)) throw error;
  return { rows, source, usedFallback: false, partial: true };
}
