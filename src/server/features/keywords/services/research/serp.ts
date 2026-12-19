import { waitUntil } from "cloudflare:workers";
import {
  SERP_ANALYSIS_DEPTH,
  type SerpLiveItem,
} from "@/server/lib/dataforseo";
import { AppError } from "@/server/lib/errors";
import {
  buildCacheKey,
  getCachedStrict,
  setCached,
} from "@/server/lib/r2-cache";
import type { SerpResultItem } from "@/types/keywords";
import { serpCacheSchema } from "@/shared/keyword-research-cache";
import { timeSearch } from "@/server/lib/searchTiming";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { normalizeKeyword } from "@/shared/keyword-text";
import { assertLocalResearchLocation } from "./local-volume";
import { readSerps } from "./serpReads";

const SERP_CACHE_TTL_SECONDS = 12 * 60 * 60;

type SerpAnalysisReason = "no_organic_results";

type SerpAnalysisResult = {
  requestedKeyword: string;
  items: SerpResultItem[];
  /** SERP depth this snapshot was crawled at — how deep the results go. */
  depth: number;
  reason?: SerpAnalysisReason;
};

// Older snapshots did not record depth. They can satisfy a shallow read
// but never a request for a deeper crawl.
const storedSerpSchema = serpCacheSchema.extend({
  depth: serpCacheSchema.shape.depth.default(SERP_ANALYSIS_DEPTH),
});

function mapOrganicSerpItems(items: SerpLiveItem[]): SerpResultItem[] {
  return items
    .filter((item) => item.type === "organic")
    .map((item, index) => ({
      // Organic rows arrive in page order.
      rank: index + 1,
      title: item.title ?? "",
      url: item.url ?? "",
      domain: item.domain ?? "",
      description: item.description ?? "",
      etv: item.etv ?? null,
      estimatedPaidTrafficCost: item.estimated_paid_traffic_cost ?? null,
      referringDomains: item.backlinks_info?.referring_domains ?? null,
      backlinks: item.backlinks_info?.backlinks ?? null,
      isNew: false,
      rankChange: null,
    }));
}

async function getSerpLiveAnalysis(
  input: {
    projectId: string;
    keyword: string;
    locationCode: number;
    languageCode: string;
    depth: number;
    locationName?: string;
  },
  billingCustomer: BillingCustomerContext,
): Promise<SerpAnalysisResult> {
  const keyword = normalizeKeyword(input.keyword);
  const { depth } = input;
  if (input.locationName) {
    await assertLocalResearchLocation(input.locationCode, input.locationName);
  }

  const cacheKey = await buildCacheKey("serp:analysis", {
    organizationId: billingCustomer.organizationId,
    projectId: input.projectId,
    keyword,
    locationCode: input.locationCode,
    languageCode: input.languageCode,
    locationName: input.locationName,
  });

  // Depth lives in the cached value, not the key: DataForSEO has no offset, so
  // a deeper crawl re-fetches the head too. A depth-100 snapshot therefore also
  // answers shallower requests, and a deeper request replaces the entry rather
  // than appending to it.
  const cachedRaw = await timeSearch("cache_read", "rankings", () =>
    getCachedStrict(cacheKey),
  );
  const cached = storedSerpSchema.safeParse(cachedRaw);
  if (cached.success && cached.data.depth >= depth) {
    return cached.data;
  }

  const [outcome] = await readSerps(billingCustomer, [
    {
      query: {
        keyword,
        locationCode: input.locationCode,
        languageCode: input.languageCode,
        locationName: input.locationName,
        depth,
      },
      receiptKey: await buildCacheKey("serp:analysis-reads", {
        organizationId: billingCustomer.organizationId,
        projectId: input.projectId,
        keyword,
        locationCode: input.locationCode,
        languageCode: input.languageCode,
        locationName: input.locationName,
        depth,
      }),
    },
  ]);
  if (outcome.status === "failed") throw outcome.error;
  if (outcome.status === "processing") {
    // Retrying collects the same search at no charge.
    throw new AppError(
      "UPSTREAM_UNAVAILABLE",
      "These search results are taking longer than usual.",
    );
  }

  const items = mapOrganicSerpItems(outcome.items);
  const result: SerpAnalysisResult = {
    requestedKeyword: keyword,
    items,
    depth,
  };
  if (items.length === 0) {
    result.reason = "no_organic_results";
  }

  // DataForSEO reports "no results" transiently, and a deeper crawl overwrites
  // the same key. Without this guard one empty re-crawl would evict a good
  // snapshot and, being the deeper entry, answer every shallower request with
  // nothing for the rest of the TTL.
  if (items.length === 0 && cached.success && cached.data.items.length > 0) {
    return result;
  }

  // waitUntil, not void: workerd cancels unregistered pending I/O once the
  // response is sent, so a fire-and-forget put never persists the cache.
  waitUntil(
    setCached(cacheKey, result, SERP_CACHE_TTL_SECONDS).catch(() => {
      console.error("keywords.serp.cache-write failed");
    }),
  );

  return result;
}

export function getSerpAnalysis(
  ...args: Parameters<typeof getSerpLiveAnalysis>
) {
  return timeSearch("results", "rankings", () => getSerpLiveAnalysis(...args));
}
