import { runAfterResponse } from "@/server/lib/background";
import { timeSearch } from "@/server/lib/searchTiming";
import { AppError } from "@/server/lib/errors";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import type { CreditFeature } from "@/shared/billing-credit-features";
import {
  CACHE_TTL,
  buildCacheKey,
  getCachedStrict,
  setCached,
} from "@/server/lib/r2-cache";
import { KeywordResearchRepository } from "@/server/features/keywords/repositories/KeywordResearchRepository";
import type { KeywordResearchRow } from "@/types/keywords";
import type { ResolvedResearchKeywordsInput } from "@/types/schemas/keywords";
import {
  KEYWORD_CACHE_VERSION,
  keywordResultSchema,
} from "@/shared/keyword-research-cache";
import { getKeywordDataProvider } from "@/shared/keyword-locations";
import {
  hasKeywordWildcard,
  keywordWildcardError,
  wildcardAnchor,
} from "@/shared/keyword-wildcard";
import { escapeLikeTerm, joinClauses } from "@/server/lib/dataforseo/filters";
import { normalizeKeyword } from "@/shared/keyword-text";
import { interleaveRows, type EnrichedKeyword } from "./helpers";
import {
  assertLocalResearchLocation,
  localizeResearchRows,
} from "./local-volume";
import {
  fetchGoogleAdsResearchRows,
  fetchResearchRowsBySource,
} from "./research-data";
import {
  MIN_NON_SEED_FOR_AUTO,
  countNonSeedKeywords,
  partialResult,
  type KeywordMode,
  type KeywordSource,
  type ResearchSource,
} from "./selection";

type ResearchResult = {
  rows: KeywordResearchRow[];
  source: ResearchSource;
  usedFallback: boolean;
  partial?: boolean;
};

async function fetchRowsFromSource(
  source: KeywordSource,
  input: ResolvedResearchKeywordsInput,
  seedKeyword: string,
  billingCustomer: BillingCustomerContext,
  opts: {
    creditFeature?: CreditFeature;
    resultLimit?: number;
    filters?: unknown[];
  } = {},
): Promise<EnrichedKeyword[]> {
  return fetchResearchRowsBySource(
    {
      source,
      seedKeyword,
      locationCode: input.locationCode,
      languageCode: input.languageCode,
      resultLimit: opts.resultLimit ?? input.resultLimit,
      includeClickstreamData: input.clickstream,
      ignoreSynonyms: !input.groupKeywords,
      filters: opts.filters,
      creditFeature: opts.creditFeature,
    },
    billingCustomer,
  );
}

/**
 * Auto blends phrase-match suggestions with category-level ideas, half the
 * limit each. Neither works as a sole default: suggestions miss sibling head
 * terms ("respite care" for "caregiving") and ideas drift toward generic
 * category terms. The old related-first behavior is worse than both — its
 * depth-3 "people also search for" graph is tiny for broad seeds and full of
 * SERP-adjacency noise — so related is only a fallback for obscure seeds
 * where the blend comes back thin.
 */
async function fetchAutoRows(
  input: ResolvedResearchKeywordsInput,
  seedKeyword: string,
  billingCustomer: BillingCustomerContext,
  creditFeature?: CreditFeature,
  onPreview?: (rows: KeywordResearchRow[]) => void,
): Promise<ResearchResult> {
  const blendOpts = {
    creditFeature,
    resultLimit: Math.ceil(input.resultLimit / 2),
  };
  // Settled, not Promise.all: each call meters its own DataForSEO spend, and
  // workerd cancels in-flight I/O once a response is sent, so throwing while
  // the sibling call is mid-flight can drop its billing write.
  async function fetchSource(source: "suggestions" | "ideas") {
    const rows = await fetchRowsFromSource(
      source,
      input,
      seedKeyword,
      billingCustomer,
      blendOpts,
    );
    if (rows.length) onPreview?.(rows.slice(0, 10));
    return rows;
  }
  const [suggestions, ideas] = await Promise.allSettled([
    fetchSource("suggestions"),
    fetchSource("ideas"),
  ]);
  if (suggestions.status === "rejected") {
    if (ideas.status === "rejected") {
      console.warn("keywords.research.ideas-leg failed");
      throw suggestions.reason;
    }
    return partialResult(suggestions.reason, "ideas", ideas.value);
  }
  if (ideas.status === "rejected")
    return partialResult(ideas.reason, "suggestions", suggestions.value);
  const blended = interleaveRows(
    suggestions.value,
    ideas.value,
    input.resultLimit,
  );

  if (countNonSeedKeywords(blended, seedKeyword) >= MIN_NON_SEED_FOR_AUTO) {
    return { rows: blended, source: "blended", usedFallback: false };
  }

  const related = await fetchRowsFromSource(
    "related",
    input,
    seedKeyword,
    billingCustomer,
    {
      creditFeature,
    },
  );

  return {
    rows: interleaveRows(blended, related, input.resultLimit),
    source: "blended",
    usedFallback: true,
  };
}

/**
 * "best * for dogs": suggestions (keywords containing a phrase) for the
 * anchor "for dogs", filtered by DataForSEO before it applies the limit, so
 * every row matches. A bare `%` at either end would let "seo" match "seoul",
 * so the pattern is pinned to word boundaries with four `like` conditions.
 */
async function fetchWildcardRows(
  input: ResolvedResearchKeywordsInput,
  seedKeyword: string,
  billingCustomer: BillingCustomerContext,
  creditFeature?: CreditFeature,
): Promise<ResearchResult> {
  const pattern = seedKeyword
    .replace(/\s+/g, " ")
    .replace(/\*+/g, "*")
    .split("*")
    .map(escapeLikeTerm)
    .join("%");
  const filters = joinClauses(
    [pattern, `${pattern} %`, `% ${pattern}`, `% ${pattern} %`].map((value) => [
      "keyword",
      "like",
      value,
    ]),
    "or",
  );
  const rows = await fetchRowsFromSource(
    "suggestions",
    input,
    wildcardAnchor(seedKeyword),
    billingCustomer,
    { creditFeature, filters },
  );
  return { rows, source: "suggestions", usedFallback: false };
}

async function fetchGoogleAdsRows(
  input: ResolvedResearchKeywordsInput,
  seedKeyword: string,
  billingCustomer: BillingCustomerContext,
  creditFeature?: CreditFeature,
): Promise<ResearchResult> {
  const rows = await fetchGoogleAdsResearchRows(
    {
      seedKeyword,
      locationCode: input.locationCode,
      languageCode: input.languageCode,
      resultLimit: input.resultLimit,
      creditFeature,
    },
    billingCustomer,
  );

  return { rows, source: "google_ads", usedFallback: false };
}

async function fetchManualRows(
  mode: Exclude<KeywordMode, "auto">,
  input: ResolvedResearchKeywordsInput,
  seedKeyword: string,
  billingCustomer: BillingCustomerContext,
  creditFeature?: CreditFeature,
): Promise<ResearchResult> {
  const rows = await fetchRowsFromSource(
    mode,
    input,
    seedKeyword,
    billingCustomer,
    {
      creditFeature,
    },
  );
  return { rows, source: mode, usedFallback: false };
}

async function buildResearchCacheKey(
  input: ResolvedResearchKeywordsInput,
  normalizedKeywords: string[],
  mode: KeywordMode,
  billingCustomer: BillingCustomerContext,
): Promise<string> {
  return buildCacheKey("kw:research", {
    cacheVersion: KEYWORD_CACHE_VERSION,
    organizationId: billingCustomer.organizationId,
    projectId: input.projectId,
    keywords: normalizedKeywords,
    locationCode: input.locationCode,
    languageCode: input.languageCode,
    resultLimit: input.resultLimit,
    mode,
    depth: 3,
    clickstream: input.clickstream,
    groupKeywords: input.groupKeywords,
    locationName: input.locationName,
  });
}

function persistRows(
  input: ResolvedResearchKeywordsInput,
  rows: EnrichedKeyword[],
): Promise<void> {
  return timeSearch("persist", "keyword_metrics", () =>
    KeywordResearchRepository.upsertKeywordMetrics(
      input,
      rows.map((row) => ({
        keyword: row.keyword,
        searchVolume: row.searchVolume,
        cpc: row.cpc,
        competition: row.competition,
        keywordDifficulty: row.keywordDifficulty,
        intent: row.intent,
        monthlySearches: JSON.stringify(row.trend),
      })),
    ),
  ).catch(() => {
    console.error("keywords.research.persist-metrics failed");
  });
}

export async function research(
  input: ResolvedResearchKeywordsInput,
  billingCustomer: BillingCustomerContext,
  creditFeature?: CreditFeature,
  onPreview?: (rows: KeywordResearchRow[]) => void,
): Promise<ResearchResult> {
  let preview = onPreview;
  function showFirst(rows: KeywordResearchRow[]) {
    preview?.(rows);
    preview = undefined;
  }
  return timeSearch(
    "results",
    input.locationName ? "local_keywords" : "keywords",
    () =>
      loadResearch(
        input,
        billingCustomer,
        creditFeature,
        onPreview ? showFirst : undefined,
      ),
  );
}

async function loadResearch(
  input: ResolvedResearchKeywordsInput,
  billingCustomer: BillingCustomerContext,
  creditFeature?: CreditFeature,
  onPreview?: (rows: KeywordResearchRow[]) => void,
  forLocalVolume = false,
): Promise<ResearchResult> {
  const uniqueKeywords = [
    ...new Set(input.keywords.map(normalizeKeyword)),
  ].filter((keyword) => keyword.length > 0);

  if (uniqueKeywords.length === 0) {
    throw new AppError("VALIDATION_ERROR");
  }

  const seedKeyword = uniqueKeywords[0];
  const wildcardError = keywordWildcardError(seedKeyword, input.locationCode);
  if (wildcardError) throw new AppError("VALIDATION_ERROR", wildcardError);
  const wildcard = hasKeywordWildcard(seedKeyword);
  const provider = getKeywordDataProvider(input.locationCode);
  // Labs source modes, clickstream, and synonym filtering don't exist for
  // Google-Ads-served countries; normalize them so equivalent requests share
  // one cache entry. Local volume replaces the clickstream volume, so a local
  // request never pays for clickstream. A wildcard always runs one filtered
  // suggestions call, whatever mode was asked for.
  const effectiveInput: ResolvedResearchKeywordsInput =
    provider === "google_ads"
      ? { ...input, mode: "auto", clickstream: false, groupKeywords: false }
      : {
          ...input,
          mode: wildcard ? "suggestions" : input.mode,
          clickstream: input.locationName ? false : input.clickstream,
        };
  const mode = effectiveInput.mode ?? "auto";
  const cacheKey = await buildResearchCacheKey(
    effectiveInput,
    uniqueKeywords,
    mode,
    billingCustomer,
  );

  const cachedRaw = await timeSearch("cache_read", "keywords", () =>
    getCachedStrict(cacheKey),
  );
  const cachedResult = keywordResultSchema.safeParse(cachedRaw);
  const cached: ResearchResult | null = cachedResult.success
    ? cachedResult.data
    : null;

  if (cached && cached.rows.length > 0) {
    return cached;
  }

  const result = effectiveInput.locationName
    ? await researchLocal(
        effectiveInput,
        effectiveInput.locationName,
        billingCustomer,
        creditFeature,
        onPreview,
      )
    : wildcard
      ? await fetchWildcardRows(
          effectiveInput,
          seedKeyword,
          billingCustomer,
          creditFeature,
        )
      : provider === "google_ads"
        ? await fetchGoogleAdsRows(
            effectiveInput,
            seedKeyword,
            billingCustomer,
            creditFeature,
          )
        : mode === "auto"
          ? await fetchAutoRows(
              effectiveInput,
              seedKeyword,
              billingCustomer,
              creditFeature,
              onPreview,
            )
          : await fetchManualRows(
              mode,
              effectiveInput,
              seedKeyword,
              billingCustomer,
              creditFeature,
            );

  // A single source can paint (and start its top results) before the R2
  // write finishes. The stream only accepts the first non-empty preview.
  if (!effectiveInput.locationName && result.rows.length)
    onPreview?.(result.rows.slice(0, 10));

  // The research is already paid for, so a failed cache write must not fail it.
  await timeSearch("cache_write", "keywords", () =>
    setCached(cacheKey, result, CACHE_TTL.researchResult),
  ).catch(() => {
    console.error("keywords.research.cache-write failed");
  });
  // Keyword metrics are stored per country, so local rows are not persisted.
  if (!effectiveInput.locationName && !forLocalVolume)
    await runAfterResponse(persistRows(effectiveInput, result.rows));

  return result;
}

/**
 * Keyword ideas, difficulty, and intent come from the national research
 * (cached and persisted as usual). One Google Ads call then replaces volume,
 * CPC, and competition with numbers for the city, county, or region.
 */
async function researchLocal(
  input: ResolvedResearchKeywordsInput,
  locationName: string,
  billingCustomer: BillingCustomerContext,
  creditFeature?: CreditFeature,
  onPreview?: (rows: KeywordResearchRow[]) => void,
): Promise<ResearchResult> {
  await assertLocalResearchLocation(input.locationCode, locationName);
  const nationalInput = { ...input, locationName: undefined };
  // Forward the first source even before the national blend finishes.
  // National volume and prices must never appear under the local label.
  function preview(rows: KeywordResearchRow[]) {
    if (rows.length)
      onPreview?.(
        rows.slice(0, 10).map((row) => ({
          ...row,
          searchVolume: null,
          trend: [],
          cpc: null,
          competition: null,
        })),
      );
  }
  const national = await loadResearch(
    nationalInput,
    billingCustomer,
    creditFeature,
    preview,
    true,
  );
  preview(national.rows); // Also covers an R2 hit.
  // Local saves rely on stored national metrics. Write them exactly once,
  // alongside the independent Ads request, and finish both before returning.
  const [rows] = await Promise.all([
    localizeResearchRows(
      national.rows,
      {
        locationCode: input.locationCode,
        locationName,
        languageCode: input.languageCode,
        creditFeature,
      },
      billingCustomer,
    ),
    persistRows(nationalInput, national.rows),
  ]);
  return { ...national, rows };
}
