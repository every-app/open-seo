import { env } from "cloudflare:workers";
import { z } from "zod";
import { buildCacheKey } from "@/server/lib/r2-cache";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import {
  LocalSeoRepository,
  type LocalTrackerRow,
} from "../repositories/LocalSeoRepository";

export type TrackerReader = { projectId: string; userId: string };

const geocodeSchema = z.object({
  status: z.string(),
  results: z.array(
    z.object({
      address_components: z.array(
        z.object({
          types: z.array(z.string()),
          long_name: z.string(),
          short_name: z.string(),
        }),
      ),
    }),
  ),
});

async function lookupCity(key: string, latitude: number, longitude: number) {
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.search = new URLSearchParams({
    latlng: `${latitude},${longitude}`,
    result_type: "locality",
    key,
  }).toString();
  const response = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) throw new Error("Geocoding unavailable");
  const { status, results } = geocodeSchema.parse(await response.json());
  if (status === "ZERO_RESULTS") return null;
  if (status !== "OK") throw new Error("Geocoding unavailable");
  const parts = results[0]?.address_components;
  const city = parts?.find((part) =>
    part.types.includes("locality"),
  )?.long_name;
  const state = parts?.find((part) =>
    part.types.includes("administrative_area_level_1"),
  )?.short_name;
  if (!city) return null;
  return state && state !== city ? `${city}, ${state}` : city;
}

// The list, map and active-check polling share the same per-user lookup.
// A moved center gets a new key. A rename or schedule change reuses it.
async function gridCity(
  userId: string,
  { projectId, latitude, longitude }: LocalTrackerRow,
) {
  const key = (await getOptionalEnvValue("GOOGLE_MAPS_API_KEY"))?.trim();
  if (!key) return null;
  const cacheKey = await buildCacheKey("grid-city", {
    userId,
    projectId,
    latitude,
    longitude,
  });
  const cached = await env.KV.get(cacheKey);
  if (cached !== null) return cached || null;
  let city: string | null;
  try {
    city = await lookupCity(key, latitude, longitude);
  } catch {
    // Tile-only keys can't geocode. Avoid retrying on every map poll.
    console.warn("local-seo.geocoding-unavailable");
    await env.KV.put(cacheKey, "", { expirationTtl: 600 });
    return null;
  }
  await env.KV.put(cacheKey, city ?? "", { expirationTtl: 30 * 86400 });
  return city;
}

export function getGridCity(userId: string, tracker: LocalTrackerRow) {
  return gridCity(userId, tracker).catch(() => {
    console.warn("local-seo.grid-location-cache-unavailable");
    return null;
  });
}

export async function listTrackers({ projectId, userId }: TrackerReader) {
  const trackers = await LocalSeoRepository.listTrackers(projectId);
  // Two coverage areas can share a center. Pay for one lookup per point.
  const cities = new Map<string, Promise<string | null>>();
  return Promise.all(
    trackers.map(async (tracker) => {
      const point = `${tracker.latitude},${tracker.longitude}`;
      const city = cities.get(point) ?? getGridCity(userId, tracker);
      cities.set(point, city);
      return { ...tracker, gridCity: await city };
    }),
  );
}
