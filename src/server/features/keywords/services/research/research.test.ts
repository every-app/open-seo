import { expect, it, vi } from "vitest";
import type { KeywordResearchRow } from "@/types/keywords";
import { EMPTY_FILTERS } from "@/client/features/keywords/keywordResearchTypes";
import { applyKeywordFiltersAndSort } from "@/client/features/keywords/hooks/useKeywordFiltering";
import { buildCacheKey } from "@/server/lib/r2-cache";
import { Currency } from "@/shared/currency";
import { research } from "./research";
import type * as ResearchData from "./research-data";

const mocks = vi.hoisted(() => ({
  cache: new Map<string, string>(),
  fetchRows: vi.fn(),
  fetchAdsRows: vi.fn(),
  adsSearchVolume: vi.fn(),
  upsertKeywordMetrics: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("cloudflare:workers", () => ({
  env: {
    R2: {
      get: async (key: string) => {
        const value = mocks.cache.get(key);
        return value === undefined ? null : { text: async () => value };
      },
      put: async (key: string, value: string) => mocks.cache.set(key, value),
    },
    KV: {
      get: async () => [
        {
          locationCode: 1026201,
          locationName: "Austin,Texas,United States",
          locationType: "City",
          displayLabel: "Austin, Texas, United States",
        },
      ],
    },
  },
}));
vi.mock("./research-data", async (importOriginal) => ({
  mapAdsKeywordItems: (await importOriginal<typeof ResearchData>())
    .mapAdsKeywordItems,
  fetchResearchRowsBySource: mocks.fetchRows,
  fetchGoogleAdsResearchRows: mocks.fetchAdsRows,
}));
vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: () => ({
    keywords: { adsSearchVolume: mocks.adsSearchVolume },
  }),
}));
vi.mock(
  "@/server/features/keywords/repositories/KeywordResearchRepository",
  () => ({
    KeywordResearchRepository: {
      upsertKeywordMetrics: mocks.upsertKeywordMetrics,
    },
  }),
);

const customer = {
  organizationId: "org_1",
  userId: "user_1",
  userEmail: "user@example.com",
};

it("keeps shared-volume keywords independently filterable through research and cache", async () => {
  const seed = {
    ...nationalPlumber,
    keyword: "caregiving",
    searchVolume: 110000,
    keywordDifficulty: 60,
    intent: "informational" as const,
  };
  const opportunity: KeywordResearchRow = {
    ...seed,
    keyword: "caregiver",
    keywordDifficulty: 20,
    intent: "commercial",
  };
  const siblings = [
    "respite care",
    "elder care",
    "adult day care",
    "care home",
  ].map((keyword) => ({ ...seed, keyword, searchVolume: 500 }));
  mocks.fetchRows.mockImplementation(async ({ source, ignoreSynonyms }) =>
    source === "suggestions"
      ? [seed]
      : ignoreSynonyms
        ? siblings
        : [opportunity, ...siblings],
  );
  const input = {
    ...autoInput("caregiving"),
    clickstream: false,
    groupKeywords: true,
  };
  // An older cached grouping must not hide the opportunity after this fix.
  const oldKey = await buildCacheKey("kw:research", {
    ...input,
    cacheVersion: 4,
    organizationId: customer.organizationId,
    depth: 3,
  });
  mocks.cache.set(
    `dataforseo-cache/${oldKey}`,
    JSON.stringify({
      rows: [{ ...seed, closeVariants: [opportunity.keyword] }],
      source: "blended",
      usedFallback: false,
    }),
  );

  const fresh = await research(input, customer);
  const cached = await research(input, customer);
  expect(mocks.fetchRows).toHaveBeenCalledTimes(2);
  expect(cached).toEqual(fresh);
  expect(fresh.rows).toContainEqual(opportunity);
  expect(fresh.source).toBe("blended");
  expect(mocks.upsertKeywordMetrics).toHaveBeenCalledWith(
    expect.objectContaining({ projectId: input.projectId }),
    expect.arrayContaining([
      expect.objectContaining({
        keyword: "caregiver",
        keywordDifficulty: 20,
        intent: "commercial",
      }),
    ]),
  );
  const filtered = applyKeywordFiltersAndSort({
    rows: cached.rows,
    money: { currency: Currency.Usd, perUsd: 1 },
    filters: { ...EMPTY_FILTERS, maxKd: "30", intents: "commercial" },
    sortField: "keyword",
    sortDir: "asc",
  });
  expect(filtered).toEqual([opportunity]);
  for (const params of mocks.fetchRows.mock.calls.slice(0, 2)) {
    expect(params[0]).toMatchObject({ ignoreSynonyms: false });
  }
  const coreOnly = await research({ ...input, groupKeywords: false }, customer);
  // The thin core-only set also exercises the related-keywords fallback.
  expect(mocks.fetchRows).toHaveBeenCalledTimes(5);
  for (const params of mocks.fetchRows.mock.calls.slice(2)) {
    expect(params[0]).toMatchObject({ ignoreSynonyms: true });
  }
  expect(coreOnly.rows).not.toContainEqual(opportunity);
  expect(await research({ ...input, groupKeywords: false }, customer)).toEqual(
    coreOnly,
  );
  expect(await research(input, customer)).toEqual(fresh);
  expect(mocks.fetchRows).toHaveBeenCalledTimes(5);
});

const nationalPlumber: KeywordResearchRow = {
  keyword: "plumber",
  searchVolume: 673000,
  trend: [{ year: 2026, month: 8, searchVolume: 673000 }],
  cpc: 34.32,
  competition: 0.1,
  keywordDifficulty: 31,
  intent: "commercial",
};

const localInput = {
  projectId: "project_1",
  keywords: ["plumber"],
  locationCode: 2840,
  languageCode: "en",
  locationName: "Austin,Texas,United States",
  resultLimit: 150 as const,
  mode: "suggestions" as const,
  clickstream: true,
  groupKeywords: false,
};

it("replaces national volume with local volume and never falls back to national", async () => {
  const collapsed = { ...nationalPlumber, keyword: "plumbers" };
  const adsRejected = { ...nationalPlumber, keyword: "plumber (24/7)" };
  mocks.fetchRows.mockResolvedValue([nationalPlumber, collapsed, adsRejected]);
  mocks.adsSearchVolume.mockResolvedValue([
    {
      keyword: "plumber",
      search_volume: 2900,
      cpc: 36.67,
      competition_index: 20,
      monthly_searches: [{ year: 2026, month: 8, search_volume: 2900 }],
    },
  ]);

  const preview = vi.fn<(rows: KeywordResearchRow[]) => void>();
  const result = await research(localInput, customer, undefined, preview);
  expect(preview.mock.calls[0][0][0]).toEqual({
    ...nationalPlumber,
    searchVolume: null,
    trend: [],
    cpc: null,
    competition: null,
  });

  expect(result.rows).toEqual([
    {
      ...nationalPlumber,
      searchVolume: 2900,
      trend: [{ year: 2026, month: 8, searchVolume: 2900 }],
      cpc: 36.67,
      competition: 0.2,
    },
    ...[collapsed, adsRejected].map((row) => ({
      ...row,
      searchVolume: null,
      trend: [],
      cpc: null,
      competition: null,
    })),
  ]);
  // Local volume replaces clickstream volume, so the national leg skips it.
  expect(mocks.fetchRows.mock.calls[0][0]).toMatchObject({
    includeClickstreamData: false,
  });
  expect(mocks.adsSearchVolume).toHaveBeenCalledWith(
    expect.objectContaining({
      keywords: ["plumber", "plumbers"],
      locationName: "Austin,Texas,United States",
    }),
  );
  // Keyword metrics are stored per country: only national numbers persist.
  expect(mocks.upsertKeywordMetrics).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ locationCode: 2840, locationName: undefined }),
    expect.arrayContaining([
      expect.objectContaining({ keyword: "plumber", searchVolume: 673000 }),
    ]),
  );

  expect(await research(localInput, customer)).toEqual(result);
  expect(mocks.adsSearchVolume).toHaveBeenCalledTimes(1);
});

it("stores national metrics for a local search whose national result is cached", async () => {
  const nationalInput = {
    ...localInput,
    keywords: ["electrician"],
    locationName: undefined,
    clickstream: false,
  };
  mocks.fetchRows.mockResolvedValue([
    { ...nationalPlumber, keyword: "electrician", searchVolume: 90500 },
  ]);
  mocks.adsSearchVolume.mockResolvedValue([]);
  await research(nationalInput, customer);
  const callsAfterNational = mocks.upsertKeywordMetrics.mock.calls.length;

  await research(
    { ...nationalInput, locationName: localInput.locationName },
    customer,
  );

  expect(mocks.fetchRows).toHaveBeenCalledTimes(1);
  expect(
    mocks.upsertKeywordMetrics.mock.calls.slice(callsAfterNational),
  ).toEqual([
    [
      expect.objectContaining({ projectId: "project_1" }),
      [
        expect.objectContaining({
          keyword: "electrician",
          searchVolume: 90500,
        }),
      ],
    ],
  ]);
});

it("rejects a location outside the country's registry before any paid call", async () => {
  await expect(
    research({ ...localInput, locationName: "Austin, TX" }, customer),
  ).rejects.toMatchObject({ code: "UNKNOWN_LOCATION" });
  expect(mocks.fetchRows).not.toHaveBeenCalled();
  expect(mocks.adsSearchVolume).not.toHaveBeenCalled();
});

function autoInput(seed: string) {
  return {
    ...localInput,
    keywords: [seed],
    mode: "auto" as const,
    locationName: undefined,
  };
}

it("researches a wildcard seed as one suggestions call filtered on word boundaries", async () => {
  mocks.fetchRows.mockResolvedValue([]);

  await research(autoInput("Best * for dogs"), customer);

  expect(mocks.fetchRows).toHaveBeenCalledTimes(1);
  expect(mocks.fetchRows.mock.calls[0][0]).toMatchObject({
    source: "suggestions",
    seedKeyword: "for dogs",
    filters: [
      ["keyword", "like", "best % for dogs"],
      "or",
      ["keyword", "like", "best % for dogs %"],
      "or",
      ["keyword", "like", "% best % for dogs"],
      "or",
      ["keyword", "like", "% best % for dogs %"],
    ],
  });
});

it("rejects a wildcard seed in a Google Ads country before any paid call", async () => {
  await expect(
    research(
      {
        ...localInput,
        keywords: ["best * for dogs"],
        locationCode: 2352, // Iceland is served from Google Ads data.
        languageCode: "is",
        locationName: undefined,
      },
      customer,
    ),
  ).rejects.toMatchObject({
    code: "VALIDATION_ERROR",
    message: "Wildcard search isn't available for this country.",
  });
  expect(mocks.fetchAdsRows).not.toHaveBeenCalled();
});

const ideas = Array.from({ length: 12 }, (_, i) => ({
  ...nationalPlumber,
  keyword: `idea ${i}`,
}));

it("shows the first useful source while the other is pending and only caches the final blend", async () => {
  let finish!: (rows: KeywordResearchRow[]) => void;
  const delayed = new Promise<KeywordResearchRow[]>((resolve) => {
    finish = resolve;
  });
  mocks.fetchRows.mockReturnValueOnce(delayed).mockResolvedValueOnce(ideas);
  const preview = vi.fn<(rows: KeywordResearchRow[]) => void>();
  const input = autoInput("early");
  const pending = research(input, customer, undefined, preview);
  await vi.waitFor(() =>
    expect(preview).toHaveBeenCalledWith(ideas.slice(0, 10)),
  );
  expect(mocks.upsertKeywordMetrics).not.toHaveBeenCalled();
  finish([nationalPlumber]);
  const result = await pending;
  expect(preview).toHaveBeenCalledOnce();
  expect(result.rows[0]).toEqual(nationalPlumber);
  expect(await research(input, customer)).toEqual(result);
  expect(mocks.fetchRows).toHaveBeenCalledTimes(2);
});

it.each(["ideas", "suggestions"])(
  "returns and caches %s when the other source times out",
  async (source) => {
    const input = autoInput(`timeout ${source}`);
    const timeout = new Error("Timed out");
    timeout.name = "DataForSEOTimeoutError";
    for (const candidate of ["suggestions", "ideas"]) {
      if (candidate === source)
        mocks.fetchRows.mockResolvedValueOnce([nationalPlumber]);
      else mocks.fetchRows.mockRejectedValueOnce(timeout);
    }
    const result = await research(input, customer);
    expect(result).toMatchObject({
      rows: [nationalPlumber],
      source,
      partial: true,
    });
    expect(await research(input, customer)).toEqual(result);
    expect(mocks.fetchRows).toHaveBeenCalledTimes(2);
  },
);

it("propagates non-timeout failures even when one source succeeds", async () => {
  const input = autoInput("partial");
  mocks.fetchRows
    .mockResolvedValueOnce([nationalPlumber])
    .mockRejectedValueOnce(new Error("source unavailable"));
  await expect(research(input, customer, undefined, vi.fn())).rejects.toThrow(
    "source unavailable",
  );
  expect(mocks.upsertKeywordMetrics).not.toHaveBeenCalled();
});

it("does not buy replacement data when the cache is unreachable", async () => {
  vi.spyOn(mocks.cache, "get").mockImplementationOnce(() => {
    throw new Error("cache unavailable");
  });
  await expect(
    research({ ...localInput, locationName: undefined }, customer),
  ).rejects.toThrow("cache unavailable");
  expect(mocks.fetchRows).not.toHaveBeenCalled();
});

it("previews local ideas and keeps the Ads result when the concurrent national save fails", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  let finish!: (rows: KeywordResearchRow[]) => void;
  const delayed = new Promise<KeywordResearchRow[]>((resolve) => {
    finish = resolve;
  });
  let failSave!: (error: Error) => void;
  const save = new Promise<void>((_, reject) => {
    failSave = reject;
  });
  mocks.upsertKeywordMetrics.mockReturnValueOnce(save);
  mocks.fetchRows
    .mockResolvedValueOnce([nationalPlumber])
    .mockReturnValueOnce(delayed);
  mocks.adsSearchVolume.mockResolvedValueOnce([
    { keyword: "plumber", search_volume: 2900 },
  ]);
  const preview = vi.fn<(rows: KeywordResearchRow[]) => void>();
  const input = { ...localInput, keywords: ["ideas"], mode: "auto" as const };
  const pending = research(input, customer, undefined, preview);
  await vi.waitFor(() => expect(preview).toHaveBeenCalledOnce());
  expect(mocks.adsSearchVolume).not.toHaveBeenCalled();
  finish(ideas);
  await vi.waitFor(() => expect(mocks.adsSearchVolume).toHaveBeenCalledOnce());
  expect(mocks.upsertKeywordMetrics).toHaveBeenCalledOnce();
  failSave(new Error("Failed query, params: private keyword"));
  expect((await pending).rows[0].searchVolume).toBe(2900);
  expect(preview).toHaveBeenCalledOnce();
  expect(log.mock.calls).toEqual([
    ["keywords.research.persist-metrics failed"],
  ]);
});
