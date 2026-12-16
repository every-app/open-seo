import { z } from "zod";
import { dataforseoGet } from "@/server/lib/dataforseo/core";
import { assertOk } from "@/server/lib/dataforseo/envelope";
import { AppError } from "@/server/lib/errors";

export type LlmResponseModelSlug =
  | "chat_gpt"
  | "claude"
  | "gemini"
  | "perplexity";

/**
 * Model names come from DataForSEO's FREE ($0) per-provider catalog
 * (`/v3/ai_optimization/{slug}/llm_responses/models`), so the app tracks new
 * model families without code changes. This matters twice over: a hardcoded
 * pin goes stale (we shipped gpt-5 while the catalog had gpt-5.5), and
 * DataForSEO BILLS tasks that fail with `Invalid Field: 'model_name'`, so a
 * name must be validated against the catalog before a paid dispatch.
 */

const catalogRowSchema = z.object({
  model_name: z.string(),
  web_search_supported: z.boolean().optional(),
});

/**
 * Snapshot fallback (2026-12-11) used when the catalog endpoint is
 * unreachable or lists no matching family alias: the aliases we know DataForSEO
 * accepts, newest first.
 */
const FALLBACK_MODEL_NAMES: Record<LlmResponseModelSlug, string[]> = {
  chat_gpt: [
    "gpt-6-luna",
    "gpt-5.6-luna",
    "gpt-5.5",
    "gpt-5.4",
    "gpt-5.2",
    "gpt-5.1",
    "gpt-5",
  ],
  claude: ["claude-sonnet-5-5", "claude-sonnet-5", "claude-sonnet-4-6"],
  gemini: ["gemini-4-hydrogen", "gemini-3.8-flash"],
  perplexity: ["sonar-reasoning-pro", "sonar-pro", "sonar"],
};

/**
 * Preferred undated family rules per provider, tried in order. Each rule
 * targets the smallest/workhorse tier for the family (Luna for ChatGPT, Sonnet
 * for Claude, Flash/Hydrogen for Gemini) and picks the highest version number
 * in DataForSEO's live catalog so new releases roll in without hardcoded pins.
 * Dated releases ("gpt-5.5-2026-04-23", "claude-sonnet-4-5-20250929") are
 * excluded because DataForSEO resolves undated aliases server-side.
 */
const LATEST_RULES: Record<LlmResponseModelSlug, readonly RegExp[]> = {
  chat_gpt: [/^gpt-(\d+(?:\.\d+)*)-luna$/, /^gpt-(\d+(?:\.\d+)*)$/],
  claude: [/^claude-sonnet-(\d+(?:-\d{1,2})*)$/],
  gemini: [/^gemini-(\d+(?:\.\d+)*)-(?:flash|hydrogen)$/],
  perplexity: [/^sonar-reasoning-pro$/],
};

function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

type CatalogEntry = {
  name: string;
  webSearchSupported: boolean;
};

function pickLatestLlmModelName(
  slug: LlmResponseModelSlug,
  entries: CatalogEntry[],
): string {
  const eligible = entries
    .filter((entry) => entry.webSearchSupported)
    .map((entry) => entry.name);
  for (const rule of LATEST_RULES[slug]) {
    let best: { name: string; version: number[] } | null = null;
    for (const name of eligible) {
      const match = rule.exec(name);
      if (!match) continue;
      const version = (match[1] ?? "0").split(/[.-]/).map(Number);
      if (!best || compareVersions(version, best.version) > 0) {
        best = { name, version };
      }
    }
    if (best) return best.name;
  }
  const fallbackMatch = FALLBACK_MODEL_NAMES[slug].find((name) =>
    eligible.includes(name),
  );
  if (fallbackMatch) return fallbackMatch;
  throw new AppError(
    "UPSTREAM_UNAVAILABLE",
    `No supported DataForSEO model available for ${slug}`,
  );
}

const CATALOG_TTL_MS = 60 * 60 * 1000;

// Per-isolate cache: the catalog is free but there's no reason to refetch it
// on every prompt. Failures are not cached, so a transient outage self-heals.
const catalogCache = new Map<
  LlmResponseModelSlug,
  { entries: CatalogEntry[]; fetchedAt: number }
>();

function fallbackCatalogEntries(slug: LlmResponseModelSlug): CatalogEntry[] {
  return FALLBACK_MODEL_NAMES[slug].map((name) => ({
    name,
    webSearchSupported: true,
  }));
}

async function getLlmModelCatalog(
  slug: LlmResponseModelSlug,
): Promise<CatalogEntry[]> {
  const cached = catalogCache.get(slug);
  if (cached && Date.now() - cached.fetchedAt < CATALOG_TTL_MS) {
    return cached.entries;
  }
  try {
    const response = await dataforseoGet(
      `/v3/ai_optimization/${slug}/llm_responses/models`,
    );
    const task = assertOk(response);
    const entries = (task.result ?? []).flatMap((row) => {
      const parsed = catalogRowSchema.safeParse(row);
      return parsed.success
        ? [
            {
              name: parsed.data.model_name,
              webSearchSupported: parsed.data.web_search_supported !== false,
            },
          ]
        : [];
    });
    if (entries.length === 0) return fallbackCatalogEntries(slug);
    catalogCache.set(slug, { entries, fetchedAt: Date.now() });
    return entries;
  } catch (error) {
    console.warn(`dataforseo.llm-models.catalog-fetch failed (${slug})`, error);
    return fallbackCatalogEntries(slug);
  }
}

/** The model to use for a provider, picked from the live catalog. */
export async function resolveLatestLlmModelName(
  slug: LlmResponseModelSlug,
): Promise<string> {
  return pickLatestLlmModelName(slug, await getLlmModelCatalog(slug));
}

/** Whether DataForSEO's catalog accepts this model name. Checked before every
 *  paid dispatch because an unknown `model_name` fails as a BILLED task. */
export async function isKnownLlmModelName(
  slug: LlmResponseModelSlug,
  modelName: string,
): Promise<boolean> {
  return (await getLlmModelCatalog(slug)).some(
    (entry) => entry.name === modelName,
  );
}
