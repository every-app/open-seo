import { z } from "zod";
import {
  KEYWORD_CACHE_VERSION,
  keywordResultSchema,
  serpCacheSchema,
} from "@/shared/keyword-research-cache";

const entrySchema = z.object({
  scope: z.string().regex(/^keyword-browser:[0-9a-f]{64}$/),
  savedAt: z.number(),
});
const CACHE_NAME = "openseo-keyword-results";
const SERP_CACHE_NAME = "openseo-keyword-rankings";
export async function clearKeywordResultCache() {
  try {
    await Promise.all([
      window.caches.delete(CACHE_NAME),
      window.caches.delete(SERP_CACHE_NAME),
    ]);
  } catch {
    // Storage may be unavailable in a private browsing session.
  }
}

const MAX_ENTRIES = 12;
const MAX_AGE_MS = 60 * 60 * 1000;

// A lookup is only a candidate. The authenticated research endpoint confirms
// the user, workspace, project, resolved market and options on every restore.
export async function openKeywordResultCache(queryKey: unknown[]) {
  return openResultCache(CACHE_NAME, queryKey, keywordResultSchema);
}

// Use the authorized project and resolved market returned by research.
// The exact initial keyword is part of the key (wildcards can change winners).
export function openRankingCache(scope: string, keyword: string) {
  return openResultCache(SERP_CACHE_NAME, [scope, keyword], serpCacheSchema);
}

async function openResultCache<T>(
  name: string,
  queryKey: unknown[],
  schema: z.ZodType<T>,
) {
  try {
    const bytes = new TextEncoder().encode(
      JSON.stringify([KEYWORD_CACHE_VERSION, ...queryKey]),
    );
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    const cache = await window.caches.open(name);
    const key = new URL("/__keyword-cache/" + hash, window.location.origin)
      .href;
    const response = await cache.match(key);
    let candidate: (z.infer<typeof entrySchema> & { result: T }) | undefined;
    if (response) {
      const raw: unknown = await response.json().catch(() => null);
      const parsed = entrySchema.extend({ result: schema }).safeParse(raw);
      const now = Date.now();
      if (
        parsed.success &&
        parsed.data.savedAt <= now &&
        now - parsed.data.savedAt < MAX_AGE_MS
      )
        candidate = parsed.data;
      else await cache.delete(key);
    }
    return {
      candidate,
      async save(scope: string, result: T) {
        try {
          await cache.put(
            key,
            new Response(
              JSON.stringify({ savedAt: Date.now(), scope, result }),
            ),
          );
          const keys = await cache.keys();
          await Promise.all(
            keys
              .slice(0, Math.max(0, keys.length - MAX_ENTRIES))
              .map((old) => cache.delete(old)),
          );
        } catch {
          // A full or disabled store must never fail a paid search.
        }
      },
    };
  } catch {
    return null;
  }
}
