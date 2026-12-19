/* eslint-disable max-lines, max-lines-per-function -- every DataForSEO research tool is covered in this one spec, matching dataforseo-research-tools.ts */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { fetchKeywordMetricsForList as FetchKeywordMetricsForList } from "@/server/lib/dataforseo/keyword-metrics";
import * as researchTools from "./dataforseo-research-tools";
import { makeToolContext, textContent } from "./tool-test-support";

const mocks = vi.hoisted(() => ({
  createDataforseoClient: vi.fn(),
  getAccessibleProject: vi.fn(),
  fetchSerpLocationsForCountry: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({
  env: {},
}));

// Keep the real fetchKeywordMetricsForList (it only routes provider calls onto
// the supplied client) so the handler's normalization is exercised end-to-end.
vi.mock("@/server/lib/dataforseo", async () => {
  const keywordMetrics = await vi.importActual<{
    fetchKeywordMetricsForList: typeof FetchKeywordMetricsForList;
  }>("@/server/lib/dataforseo/keyword-metrics");
  return {
    createDataforseoClient: mocks.createDataforseoClient,
    fetchKeywordMetricsForList: keywordMetrics.fetchKeywordMetricsForList,
  };
});

vi.mock("@/server/lib/dataforseo/serp-locations", () => ({
  fetchSerpLocationsForCountry: mocks.fetchSerpLocationsForCountry,
}));

vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: {
    getAccessibleProject: mocks.getAccessibleProject,
  },
}));

const toolContext = makeToolContext();

const usProjectRow = {
  id: "project_1",
  locationCode: 2840,
  languageCode: "en",
};

describe("DataForSEO research MCP tools", () => {
  beforeEach(() => {
    mocks.getAccessibleProject.mockResolvedValue(usProjectRow);
    mocks.fetchSerpLocationsForCountry.mockResolvedValue([
      { locationName: "San Jose,California,United States" },
    ]);
  });

  it("searches local businesses, rounding fractional radii and trimming rows", async () => {
    const businessListings = vi.fn().mockResolvedValue([
      {
        title: "Acme Cafe",
        url: "https://acme-cafe.example",
        // Bulky fields that overflow MCP clients must not reach the response.
        popular_times: { monday: [] },
        attributes: { available_attributes: {} },
      },
    ]);
    mocks.createDataforseoClient.mockReturnValue({
      business: { businessListings },
    });

    const result = await researchTools.searchLocalBusinessesTool.handler(
      {
        projectId: "project_1",
        query: "Acme Cafe",
        near: {
          latitude: 33.123456789,
          longitude: -84.987654321,
          radiusKm: 1.5,
        },
        categories: ["cafe"],
      },
      toolContext,
    );

    // Business Listings rejects fractional radii: 1.5 km rounds to 2.
    expect(businessListings).toHaveBeenCalledWith(
      expect.objectContaining({
        locationCoordinate: "33.1234568,-84.9876543,2",
        categories: ["cafe"],
      }),
    );
    expect(result.structuredContent.businesses).toEqual([
      { title: "Acme Cafe", url: "https://acme-cafe.example" },
    ]);
  });

  it("maps local business rating/review/claim filters onto the provider call", async () => {
    const businessListings = vi.fn().mockResolvedValue([]);
    mocks.createDataforseoClient.mockReturnValue({
      business: { businessListings },
    });

    await researchTools.searchLocalBusinessesTool.handler(
      {
        projectId: "project_1",
        near: { latitude: 33, longitude: -84, radiusKm: 5 },
        minRating: 4,
        minReviews: 25,
        isClaimed: false,
        sortBy: "reviews",
        offset: 20,
      },
      toolContext,
    );

    expect(businessListings).toHaveBeenCalledWith(
      expect.objectContaining({
        isClaimed: false,
        filters: [
          ["rating.value", ">=", 4],
          "and",
          ["rating.votes_count", ">=", 25],
        ],
        orderBy: ["rating.votes_count,desc"],
        offset: 20,
      }),
    );
  });

  it("fetches one local SERP with search_places disabled and trims rows", async () => {
    const local = vi.fn().mockResolvedValue([
      {
        type: "maps_paid_item",
        title: "Sponsored Cafe",
        rank_group: 1,
        rank_absolute: 1,
      },
      {
        type: "maps_search",
        title: "Acme Cafe",
        rank_group: 1,
        rank_absolute: 2,
        // Dead-weight provider fields must not reach the response.
        main_image: "https://lh3.example/huge",
        feature_id: "0xabc:0xdef",
      },
    ]);

    mocks.createDataforseoClient.mockReturnValue({
      serp: { local },
    });
    const { getLocalSerpResultsTool } = researchTools;

    const result = await getLocalSerpResultsTool.handler(
      {
        projectId: "project_1",
        keyword: "coffee",
        near: {
          latitude: 33.123456789,
          longitude: -84.987654321,
          zoom: 14,
        },
      },
      toolContext,
    );

    expect(local).toHaveBeenCalledWith(
      expect.objectContaining({
        locationCoordinate: "33.1234568,-84.9876543,14z",
        searchPlaces: false,
        searchType: "maps",
        device: "mobile",
      }),
    );

    const content = z
      .object({ results: z.array(z.object({}).passthrough()) })
      .passthrough()
      .parse(result.structuredContent);
    expect(content.results).toEqual([
      {
        title: "Sponsored Cafe",
        rank: null,
        rank_absolute: 1,
        sponsored: true,
      },
      { title: "Acme Cafe", rank: 1, rank_absolute: 2, sponsored: false },
    ]);
    expect(textContent(result)).toContain("rank | position | title | rating");
    expect(textContent(result)).toContain("sponsored | 1 | Sponsored Cafe");
    expect(textContent(result)).toContain("1 | 2 | Acme Cafe");
  });

  // Local Finder marks ads with is_paid and gives them the same type, so its
  // rank_group counts the ads too.
  it("ranks Local Finder results without its sponsored listings", async () => {
    const local = vi.fn().mockResolvedValue([
      { type: "local_pack", is_paid: true, title: "Ad", rank_group: 1 },
      { type: "local_pack", is_paid: false, title: "Acme", rank_group: 2 },
    ]);
    mocks.createDataforseoClient.mockReturnValue({ serp: { local } });

    const result = await researchTools.getLocalSerpResultsTool.handler(
      {
        projectId: "project_1",
        keyword: "coffee",
        near: { latitude: 33.1, longitude: -84.9 },
        searchType: "local_finder",
      },
      toolContext,
    );

    expect(result.structuredContent).toMatchObject({
      results: [
        { title: "Ad", rank: null, sponsored: true },
        { title: "Acme", rank: 1, sponsored: false },
      ],
    });
  });

  // EVE-67: a coordinate with no zoom lets DataForSEO pick one, and its guess
  // returned 1 row for "bookkeeping services" at this exact coordinate — the
  // agent then told the customer they had no competitors.
  it("falls back to a city-sized zoom when the caller gives no zoom", async () => {
    const local = vi.fn().mockResolvedValue([]);
    mocks.createDataforseoClient.mockReturnValue({ serp: { local } });

    await researchTools.getLocalSerpResultsTool.handler(
      {
        projectId: "project_1",
        keyword: "bookkeeping services",
        near: { latitude: 37.3079, longitude: -121.8917 },
      },
      toolContext,
    );

    expect(local).toHaveBeenCalledWith(
      expect.objectContaining({
        locationCoordinate: "37.3079,-121.8917,12z",
      }),
    );
  });

  it("fetches Google Business Q&A as an explicit tool", async () => {
    const questionsAnswers = vi
      .fn()
      .mockResolvedValue([{ question_text: "Do you serve breakfast?" }]);

    mocks.createDataforseoClient.mockReturnValue({
      business: { questionsAnswers },
    });
    const { getGoogleBusinessQuestionsTool } = researchTools;

    const result = await getGoogleBusinessQuestionsTool.handler(
      {
        projectId: "project_1",
        cid: "123",
        near: {
          latitude: 33.123456789,
          longitude: -84.987654321,
          radiusKm: 5,
        },
      },
      toolContext,
    );

    expect(questionsAnswers).toHaveBeenCalledWith(
      expect.objectContaining({
        // The identifier trio rides the shared cid:/place_id: prefixes.
        keyword: "cid:123",
        locationCoordinate: "33.1234568,-84.9876543,5000",
      }),
    );
    const content = z
      .object({ questions: z.array(z.object({ question_text: z.string() })) })
      .passthrough()
      .parse(result.structuredContent);
    expect(content.questions).toEqual([
      { question_text: "Do you serve breakfast?" },
    ]);
  });

  it("filters SERP competitors only by explicit excluded domains", async () => {
    const serpCompetitors = vi.fn().mockResolvedValue([
      { domain: "directory.example", visibility: 10 },
      { domain: "competitor.example", visibility: 5 },
    ]);

    mocks.createDataforseoClient.mockReturnValue({
      labs: { serpCompetitors },
    });
    const { findSerpCompetitorsTool } = researchTools;

    const result = await findSerpCompetitorsTool.handler(
      {
        projectId: "project_1",
        keywords: ["coffee"],
        excludeDomains: ["directory.example"],
      },
      toolContext,
    );

    const content = z
      .object({ competitors: z.array(z.object({ domain: z.string() })) })
      .passthrough()
      .parse(result.structuredContent);
    expect(content.competitors.map((row) => row.domain)).toEqual([
      "competitor.example",
    ]);
    expect(textContent(result)).toContain("domain | keywords | avg pos");
    expect(textContent(result)).toContain("competitor.example");
  });

  it("normalizes keyword_overview rows with difficulty and intent, sorted by the requested field", async () => {
    const keywordOverview = vi.fn().mockResolvedValue([
      {
        keyword: "seo automation",
        keyword_info: {
          search_volume: 2400,
          cpc: 25.6,
          competition: 0.24,
          competition_level: "LOW",
        },
        keyword_properties: { keyword_difficulty: 18 },
        search_intent_info: { main_intent: "commercial" },
      },
      { keyword: "high", keyword_info: { search_volume: 9000 } },
      { keyword: "low", keyword_info: { search_volume: 10 } },
    ]);

    mocks.createDataforseoClient.mockReturnValue({
      labs: { keywordOverview },
    });
    const result = await researchTools.getKeywordMetricsTool.handler(
      {
        projectId: "project_1",
        keywords: ["seo automation", "high", "low"],
        sortBy: "search_volume",
        // Doubles the credit cost, so it must reach the paid call.
        includeClickstreamData: true,
      },
      toolContext,
    );

    expect(keywordOverview).toHaveBeenCalledWith(
      expect.objectContaining({
        keywords: ["seo automation", "high", "low"],
        locationCode: 2840,
        languageCode: "en",
        includeClickstreamData: true,
        creditFeature: "keyword_research",
      }),
    );
    const rows = z
      .object({
        keywords: z.array(
          z
            .object({
              keyword: z.string(),
              search_volume: z.number().nullable(),
              keyword_difficulty: z.number().nullable(),
              main_intent: z.string().nullable(),
            })
            .passthrough(),
        ),
      })
      .passthrough()
      .parse(result.structuredContent).keywords;
    expect(rows.map((row) => row.keyword)).toEqual([
      "high",
      "seo automation",
      "low",
    ]);
    expect(rows[1]).toMatchObject({
      keyword: "seo automation",
      search_volume: 2400,
      keyword_difficulty: 18,
      main_intent: "commercial",
    });
    const out = textContent(result);
    expect(out).toContain(
      "keyword | volume | trend | KD | CPC | competition | intent",
    );
    expect(out).toContain("seo automation");
  });

  it("sends keywords in the form DataForSEO has data for", async () => {
    const keywordOverview = vi.fn().mockResolvedValue([]);
    mocks.createDataforseoClient.mockReturnValue({
      labs: { keywordOverview },
    });

    await researchTools.getKeywordMetricsTool.handler(
      {
        projectId: "project_1",
        keywords: [
          "İstanbul otel",
          // Must not become "ıstanbul", which has no data either.
          "Istanbul otel",
          "KIRMIZI ELBİSE",
          "ca\u0300 phe\u0302", // decomposed accents
          "\u095e\u094b\u0928", // precomposed nukta letter
          "ｉｐｈｏｎｅ",
          "ｶﾌｪ",
          "schuhe  damen",
        ],
      },
      toolContext,
    );

    expect(keywordOverview).toHaveBeenCalledWith(
      expect.objectContaining({
        keywords: [
          "istanbul otel",
          "kirmizi elbise",
          "c\u00e0 ph\u00ea",
          "\u092b\u093c\u094b\u0928",
          "iphone",
          "カフェ",
          "schuhe damen",
        ],
      }),
    );
  });

  it("scopes volume and CPC to a city while KD and intent stay national", async () => {
    const keywordOverview = vi.fn().mockResolvedValue([
      {
        keyword: "headliner repair",
        keyword_info: { search_volume: 5400, cpc: 3.1 },
        keyword_properties: { keyword_difficulty: 22 },
        search_intent_info: { main_intent: "commercial" },
      },
    ]);
    const adsSearchVolume = vi
      .fn()
      .mockResolvedValue([
        { keyword: "headliner repair", search_volume: 90, cpc: 14.2 },
      ]);
    mocks.createDataforseoClient.mockReturnValue({
      labs: { keywordOverview },
      keywords: { adsSearchVolume },
    });

    const result = await researchTools.getKeywordMetricsTool.handler(
      {
        projectId: "project_1",
        // Google Ads omits the second keyword for this city.
        keywords: ["headliner repair", "headliner repair nearby"],
        locationName: "San Jose,California,United States",
        includeClickstreamData: true,
      },
      toolContext,
    );

    expect(adsSearchVolume).toHaveBeenCalledWith(
      expect.objectContaining({
        locationName: "San Jose,California,United States",
      }),
    );
    // Labs supplies only KD and intent here, so clickstream would be paid
    // for and discarded.
    expect(keywordOverview).toHaveBeenCalledWith(
      expect.objectContaining({ includeClickstreamData: false }),
    );
    const rows = z
      .object({ keywords: z.array(z.record(z.string(), z.unknown())) })
      .passthrough()
      .parse(result.structuredContent).keywords;
    expect(rows[0]).toMatchObject({
      keyword: "headliner repair",
      search_volume: 90,
      cpc: 14.2,
      keyword_difficulty: 22,
      main_intent: "commercial",
    });
    const text = textContent(result);
    expect(text).toContain(
      "Volume, trend, CPC, and competition are for San Jose,California,United States; KD and intent are national.",
    );
    expect(text).toContain("1 requested keyword returned no search volume");
  });

  it("rejects an unknown area before any paid call", async () => {
    const keywordOverview = vi.fn();
    const adsSearchVolume = vi.fn();
    mocks.createDataforseoClient.mockReturnValue({
      labs: { keywordOverview },
      keywords: { adsSearchVolume },
    });

    await expect(
      researchTools.getKeywordMetricsTool.handler(
        {
          projectId: "project_1",
          keywords: ["headliner repair"],
          locationName: "San Jose, CA",
        },
        toolContext,
      ),
    ).rejects.toMatchObject({ code: "UNKNOWN_LOCATION" });
    expect(keywordOverview).not.toHaveBeenCalled();
    expect(adsSearchVolume).not.toHaveBeenCalled();
  });

  it("serves a Google-Ads-only location (Iceland) from adsSearchVolume without KD/intent", async () => {
    const keywordOverview = vi.fn();
    const adsSearchVolume = vi.fn().mockResolvedValue([
      {
        keyword: "hotel reykjavik",
        search_volume: 1300,
        cpc: 2.54,
        competition: "HIGH",
        competition_index: 42,
      },
    ]);

    mocks.createDataforseoClient.mockReturnValue({
      labs: { keywordOverview },
      keywords: { adsSearchVolume },
    });

    const result = await researchTools.getKeywordMetricsTool.handler(
      {
        projectId: "project_1",
        keywords: ["hotel reykjavik"],
        // Iceland is not supported by DataForSEO Labs; the tool must resolve
        // the market with the Ads-aware resolver rather than the Labs-only one.
        locationCode: 2352,
        languageCode: "is",
      },
      toolContext,
    );

    expect(keywordOverview).not.toHaveBeenCalled();
    expect(adsSearchVolume).toHaveBeenCalledWith(
      expect.objectContaining({
        keywords: ["hotel reykjavik"],
        locationCode: 2352,
        languageCode: "is",
        creditFeature: "keyword_research",
      }),
    );
    const rows = z
      .object({ keywords: z.array(z.record(z.string(), z.unknown())) })
      .passthrough()
      .parse(result.structuredContent).keywords;
    expect(rows[0]).toMatchObject({
      keyword: "hotel reykjavik",
      search_volume: 1300,
      keyword_difficulty: null,
      main_intent: null,
    });
  });
});

describe("get_ranked_keywords scope handling", () => {
  const rankedKeywords =
    vi.fn<
      (input: {
        filters?: unknown[];
      }) => Promise<{ items: unknown[]; totalCount: number }>
    >();

  beforeEach(() => {
    mocks.getAccessibleProject.mockResolvedValue(usProjectRow);
    rankedKeywords.mockResolvedValue({ items: [], totalCount: 0 });
    mocks.createDataforseoClient.mockReturnValue({
      domain: { rankedKeywords },
    });
  });

  it("passes only explicit brand exclusions to ranked keyword filters", async () => {
    await researchTools.getRankedKeywordsTool.handler(
      {
        projectId: "project_1",
        target: "acmeexample.com",
        scope: "subdomains",
        excludeBrandTerms: ["acme"],
      },
      toolContext,
    );

    expect(rankedKeywords).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: [["keyword_data.keyword", "not_ilike", "%acme%"]],
      }),
    );
  });

  it("defaults a bare domain to subdomains scope with no scope filters", async () => {
    const result = await researchTools.getRankedKeywordsTool.handler(
      { projectId: "project_1", target: "acmeexample.com" },
      toolContext,
    );

    expect(rankedKeywords).toHaveBeenCalledWith(
      expect.objectContaining({
        target: "acmeexample.com",
        filters: undefined,
      }),
    );
    expect(result.structuredContent).toMatchObject({
      target: "acmeexample.com",
      scope: "subdomains",
    });
  });

  // The clause shape itself is pinned in researchScopeFilters.test.ts; here
  // only "the scope filter reaches the API call" is the invariant.
  it("sends scope filters for an explicit narrower scope", async () => {
    await researchTools.getRankedKeywordsTool.handler(
      { projectId: "project_1", target: "acmeexample.com", scope: "domain" },
      toolContext,
    );

    expect(Array.isArray(rankedKeywords.mock.calls[0]?.[0].filters)).toBe(true);
  });
});
