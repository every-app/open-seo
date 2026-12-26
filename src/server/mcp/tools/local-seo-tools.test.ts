/* eslint-disable max-lines -- every local-SEO tool is covered in this one spec, matching local-seo-tools.ts */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/server/lib/errors";
import {
  getBusinessProfileTool,
  getBusinessReviewsTool,
  getLocalRankGridTool,
  listBusinessCategoriesTool,
} from "./local-seo-tools";
import { makeToolContext, textContent } from "./tool-test-support";

const mocks = vi.hoisted(() => ({
  createDataforseoClient: vi.fn(),
  fetchBusinessDataTaskResult: vi.fn(),
  fetchBusinessListingsCategories: vi.fn(),
  fetchLocalSerpTaskResult: vi.fn(),
  getAccessibleProject: vi.fn(),
  getDistanceUnit: vi.fn(),
  localTaskPost:
    vi.fn<
      (input: {
        locationCoordinates: string[];
      }) => Promise<Array<string | null>>
    >(),
  getCached: vi.fn(),
  setCached: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));

vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: mocks.createDataforseoClient,
  fetchBusinessDataTaskResult: mocks.fetchBusinessDataTaskResult,
  fetchBusinessListingsCategories: mocks.fetchBusinessListingsCategories,
  fetchLocalSerpTaskResult: mocks.fetchLocalSerpTaskResult,
}));

vi.mock("@/server/lib/r2-cache", () => ({
  // Distinct params give distinct keys, without the real hash's native async
  // (which fake timers can't drive).
  buildCacheKey: async (prefix: string, params: Record<string, unknown>) =>
    `${prefix}:${JSON.stringify(params)}`,
  getCached: mocks.getCached,
  getCachedStrict: mocks.getCached,
  setCached: mocks.setCached,
}));

vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: {
    getAccessibleProject: mocks.getAccessibleProject,
  },
}));

vi.mock("@/server/auth/repositories/AuthRepository", () => ({
  AuthRepository: { getDistanceUnit: mocks.getDistanceUnit },
}));

const toolContext = makeToolContext();

beforeEach(() => {
  mocks.getAccessibleProject.mockResolvedValue({
    id: "project_1",
    locationCode: 2840,
    languageCode: "en",
  });
  mocks.getCached.mockResolvedValue(null);
  mocks.setCached.mockResolvedValue(undefined);
  mocks.getDistanceUnit.mockResolvedValue(null);
});

describe("get_business_profile", () => {
  it("rejects anything other than exactly one business identifier", async () => {
    await expect(
      getBusinessProfileTool.handler(
        { projectId: "project_1", businessName: "Acme Cafe", cid: "123" },
        toolContext,
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(
      getBusinessProfileTool.handler({ projectId: "project_1" }, toolContext),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("passes a cid as a prefixed keyword with a metre-radius coordinate", async () => {
    const myBusinessInfo = vi.fn().mockResolvedValue({
      title: "Acme Cafe",
      category: "Coffee shop",
      rating: { value: 4.6, votes_count: 210 },
      is_claimed: true,
    });
    mocks.createDataforseoClient.mockReturnValue({
      business: { myBusinessInfo },
    });

    const result = await getBusinessProfileTool.handler(
      {
        projectId: "project_1",
        cid: "123",
        near: { latitude: 33.123456789, longitude: -84.987654321, radiusKm: 5 },
      },
      toolContext,
    );

    expect(myBusinessInfo).toHaveBeenCalledWith({
      keyword: "cid:123",
      locationCoordinate: "33.1234568,-84.9876543,5000",
      locationCode: undefined,
      languageCode: "en",
    });
    const out = textContent(result);
    expect(out).toContain("- title: Acme Cafe");
    expect(out).toContain("- rating: 4.60 from 210 reviews");
    expect(out).toContain("- claimed: yes");
  });

  it("falls back to the project market when no coordinate is given", async () => {
    const myBusinessInfo = vi.fn().mockResolvedValue(null);
    mocks.createDataforseoClient.mockReturnValue({
      business: { myBusinessInfo },
    });

    const result = await getBusinessProfileTool.handler(
      { projectId: "project_1", businessName: "Acme Cafe" },
      toolContext,
    );

    expect(myBusinessInfo).toHaveBeenCalledWith({
      keyword: "Acme Cafe",
      locationCoordinate: undefined,
      locationCode: 2840,
      languageCode: "en",
    });
    expect(result.structuredContent.profile).toBeNull();
  });
});

describe("get_business_reviews", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns a resumable taskId when the task is still queued", async () => {
    vi.useFakeTimers();
    const reviewsTaskPost = vi.fn().mockResolvedValue("task-1");
    mocks.createDataforseoClient.mockReturnValue({
      business: { reviewsTaskPost },
    });
    mocks.fetchBusinessDataTaskResult.mockResolvedValue({
      status: "pending",
      result: null,
    });

    const pending = getBusinessReviewsTool.handler(
      { projectId: "project_1", cid: "123" },
      toolContext,
    );
    await vi.runAllTimersAsync();
    const result = await pending;

    expect(reviewsTaskPost).toHaveBeenCalledWith(
      expect.objectContaining({
        cid: "123",
        depth: 20,
        sortBy: "newest",
        includeOtherSources: false,
      }),
    );
    expect(result.structuredContent).toMatchObject({
      status: "processing",
      taskId: "google:task-1",
    });
    expect(textContent(result)).toContain('taskId "google:task-1"');
  });

  it("keeps the taskId recoverable when collection fails after a paid post", async () => {
    const reviewsTaskPost = vi.fn().mockResolvedValue("task-1");
    mocks.createDataforseoClient.mockReturnValue({
      business: { reviewsTaskPost },
    });
    mocks.fetchBusinessDataTaskResult.mockRejectedValue(
      new AppError("UPSTREAM_UNAVAILABLE", "DataForSEO HTTP 502"),
    );

    const failing = getBusinessReviewsTool.handler(
      { projectId: "project_1", cid: "123" },
      toolContext,
    );
    await expect(failing).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
    });
    await expect(failing).rejects.toThrow('taskId "google:task-1"');
  });

  it("resumes from a taskId without posting a new task, rejecting taskIds from elsewhere", async () => {
    const reviewsTaskPost = vi.fn();
    mocks.createDataforseoClient.mockReturnValue({
      business: { reviewsTaskPost },
    });
    mocks.fetchBusinessDataTaskResult.mockResolvedValue({
      status: "completed",
      result: {
        reviews_count: 2,
        items: [
          {
            rank_absolute: 1,
            time_ago: "a month ago",
            rating: { value: 5 },
            profile_name: "Cam P.",
            review_text: "Rare bottles and great staff.",
            owner_answer: "Thanks!",
          },
        ],
      },
    });

    const result = await getBusinessReviewsTool.handler(
      { projectId: "project_1", taskId: "extended:task-9" },
      toolContext,
    );

    expect(reviewsTaskPost).not.toHaveBeenCalled();
    // The prefix picks the endpoint, so a resume never needs the original args.
    expect(mocks.fetchBusinessDataTaskResult).toHaveBeenCalledWith({
      endpoint: "extended_reviews",
      taskId: "task-9",
    });
    expect(result.structuredContent).toMatchObject({
      status: "completed",
      taskId: "extended:task-9",
    });
    const out = textContent(result);
    expect(out).toContain(
      "# | when | rating | author | source | review | owner reply",
    );
    expect(out).toContain("Rare bottles and great staff.");
    // The owner's own words, not a yes/no — answering reviews reads them.
    expect(out).toContain("| Thanks!");

    await expect(
      getBusinessReviewsTool.handler(
        { projectId: "project_1", taskId: "task-9" },
        toolContext,
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});

describe("get_local_rank_grid", () => {
  const gridArgs = {
    projectId: "project_1",
    keyword: "coffee",
    target: { cid: "123" },
    center: { latitude: 40, longitude: -74 },
  };
  // Receipts persist across calls within a test, as R2 would.
  const receipts = new Map<string, unknown>();

  beforeEach(() => {
    receipts.clear();
    mocks.getCached.mockImplementation(
      async (key: string) => receipts.get(key) ?? null,
    );
    mocks.setCached.mockImplementation(async (key: string, value: unknown) => {
      receipts.set(key, value);
    });
    // One queued task per grid point, named after the point's index.
    mocks.localTaskPost.mockImplementation(async ({ locationCoordinates }) =>
      locationCoordinates.map((_, index) => `task-${index}`),
    );
    mocks.createDataforseoClient.mockReturnValue({
      serp: { localTaskPost: mocks.localTaskPost },
    });
    completeTasks([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // oxlint-disable-next-line unicorn/consistent-function-scoping -- existing nested helper
  function completeTasks(items: unknown[]) {
    mocks.fetchLocalSerpTaskResult.mockResolvedValue({
      status: "completed",
      items,
    });
  }

  it("posts one queued search per point of a 3x3 grid, north row first", async () => {
    await getLocalRankGridTool.handler(
      { ...gridArgs, spacingKm: 2 },
      toolContext,
    );

    // 2 km spacing at latitude 40: 0.0180874 deg of latitude, 0.0234532 deg of
    // longitude. Every point carries a zoom derived from the grid (13z here)
    // so each point's viewport reaches the center instead of hiding a
    // business one grid step east or west. Results map back to points by
    // position, so the order is part of the contract.
    expect(mocks.localTaskPost).toHaveBeenCalledTimes(1);
    expect(mocks.localTaskPost).toHaveBeenCalledWith(
      expect.objectContaining({
        locationCoordinates: [
          "40.0180874,-74.0234532,13z",
          "40.0180874,-74,13z",
          "40.0180874,-73.9765468,13z",
          "40,-74.0234532,13z",
          "40,-74,13z",
          "40,-73.9765468,13z",
          "39.9819126,-74.0234532,13z",
          "39.9819126,-74,13z",
          "39.9819126,-73.9765468,13z",
        ],
        device: "mobile",
        depth: 20,
      }),
    );
  });

  it("zooms a 5x5 grid out far enough for the edge columns to reach the center", async () => {
    await getLocalRankGridTool.handler(
      { ...gridArgs, gridSize: 5, spacingKm: 2 },
      toolContext,
    );

    // The edge columns are 4 km from the center, past a 13z mobile viewport.
    const { locationCoordinates } = mocks.localTaskPost.mock.calls[0][0];
    expect(locationCoordinates).toHaveLength(25);
    for (const coordinate of locationCoordinates) {
      expect(coordinate).toMatch(/,12z$/);
    }
  });

  it("reports a completed point with no leader when every listing is paid", async () => {
    completeTasks([{ type: "maps_paid_item", title: "Ad" }]);
    const result = await getLocalRankGridTool.handler(gridArgs, toolContext);

    expect(result.structuredContent).toMatchObject({
      status: "completed",
      summary: { pointsFound: 0, averageRank: null },
    });
    expect(result.structuredContent).toHaveProperty(
      "grid.0",
      expect.objectContaining({ rank: null, resultsCount: 0, topResult: null }),
    );
  });

  it("subtracts only preceding ads when only absolute ranks are available", async () => {
    completeTasks([
      { type: "maps_paid_item", rank_absolute: 1 },
      { rank_absolute: 2, cid: "999" },
      { type: "maps_paid_item", rank_absolute: 3 },
      { rank_absolute: 6, cid: "123" },
      { type: "maps_paid_item", rank_absolute: 7 },
    ]);
    const result = await getLocalRankGridTool.handler(gridArgs, toolContext);

    expect(result.structuredContent).toMatchObject({
      summary: { averageRank: 4, top3Count: 0 },
    });
  });

  it("uses unpaid order when neither rank is available", async () => {
    completeTasks([{ type: "maps_paid_item" }, { cid: "999" }, { cid: "123" }]);
    const result = await getLocalRankGridTool.handler(gridArgs, toolContext);

    expect(result.structuredContent).toMatchObject({
      summary: { averageRank: 2, pointsFound: 9 },
    });
  });

  it("ranks by exact cid match and summarizes coverage", async () => {
    completeTasks([
      { rank_absolute: 1, title: "Other Cafe", cid: "999" },
      { rank_absolute: 2, title: "Acme Cafe", cid: "123", place_id: "p1" },
    ]);

    const result = await getLocalRankGridTool.handler(gridArgs, toolContext);

    expect(result.structuredContent).toMatchObject({
      status: "completed",
      summary: {
        pointsSearched: 9,
        pointsFound: 9,
        averageRank: 2,
        top3Count: 9,
      },
      matchedBusiness: { title: "Acme Cafe", cid: "123", placeId: "p1" },
    });
    const out = textContent(result);
    expect(out).toContain(" 2  2  2");
    expect(out).toContain(
      "Matched business: Acme Cafe (cid 123, place_id p1).",
    );
  });

  it("writes distances in miles for a US project when the user has no saved unit", async () => {
    const result = await getLocalRankGridTool.handler(gridArgs, toolContext);

    expect(result.structuredContent).toMatchObject({ distanceUnit: "mi" });
    expect(textContent(result)).toContain("1.2 mi between points");
  });

  it("writes distances in the user's saved unit over the project's market", async () => {
    mocks.getDistanceUnit.mockResolvedValue("km");

    const result = await getLocalRankGridTool.handler(gridArgs, toolContext);

    expect(result.structuredContent).toMatchObject({ distanceUnit: "km" });
    expect(textContent(result)).toContain("2 km between points");
  });

  it("does not give a shop credit for an ad-only appearance on a grid", async () => {
    completeTasks([
      { type: "maps_paid_item", title: "Acme Cafe", rank_absolute: 1 },
      { title: "Other Cafe", cid: "999", rank_absolute: 2, rank_group: 1 },
    ]);
    const result = await getLocalRankGridTool.handler(
      { ...gridArgs, target: { name: "Acme Cafe" } },
      toolContext,
    );
    expect(result.structuredContent).toMatchObject({
      matchedBusiness: null,
      summary: { pointsFound: 0 },
    });
    expect(result.structuredContent).toHaveProperty(
      "grid.0",
      expect.objectContaining({
        rank: null,
        resultsCount: 1,
        topResult: { title: "Other Cafe", cid: "999" },
      }),
    );
    // A text-only client reads the same context: the ASCII grid alone can't
    // tell "outranked" from "nobody ranked here".
    const out = textContent(result);
    expect(out).toContain(
      "row | col | lat | lon | rank | results | top result",
    );
    expect(out).toContain(
      "0 | 0 | 40.0180874 | -74.0234532 | — | 1 | Other Cafe | 999",
    );
  });

  it("matches a name case-insensitively and uses the unpaid listing's group rank", async () => {
    completeTasks([
      { type: "maps_paid_item", title: "Acme Cafe", rank_absolute: 1 },
      { title: "ACME Cafe Downtown", rank_absolute: 6, rank_group: 4 },
    ]);

    const result = await getLocalRankGridTool.handler(
      { ...gridArgs, target: { name: "acme cafe" } },
      toolContext,
    );

    expect(result.structuredContent).toMatchObject({
      summary: { pointsFound: 9, averageRank: 4 },
    });
  });

  it("never matches by name when a cid is given", async () => {
    // A similarly named business must not count as the target's rank.
    completeTasks([{ rank_absolute: 1, title: "Acme Cafe", cid: "999" }]);

    const result = await getLocalRankGridTool.handler(
      { ...gridArgs, target: { cid: "123", name: "acme cafe" } },
      toolContext,
    );

    expect(result.structuredContent).toMatchObject({
      summary: { pointsFound: 0 },
      matchedBusiness: null,
    });
  });

  it("keeps the grid when DataForSEO refuses one point's search", async () => {
    mocks.localTaskPost.mockImplementation(async ({ locationCoordinates }) =>
      locationCoordinates.map((_, index) =>
        index === 0 ? null : `task-${index}`,
      ),
    );
    completeTasks([{ rank_absolute: 3, cid: "123" }]);

    const result = await getLocalRankGridTool.handler(gridArgs, toolContext);

    expect(result.structuredContent).toMatchObject({
      status: "completed",
      summary: { pointsSearched: 9, pointsFound: 8 },
    });
    expect(result.structuredContent).toHaveProperty("grid.0.error", true);
  });

  it("surfaces the upstream error when every search fails, and lets a retry post fresh searches", async () => {
    mocks.fetchLocalSerpTaskResult.mockResolvedValue({
      status: "failed",
      message: "Internal Error.",
    });

    const failing = getLocalRankGridTool.handler(gridArgs, toolContext);
    await expect(failing).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
    });
    await expect(failing).rejects.toThrow("Internal Error.");

    await expect(
      getLocalRankGridTool.handler(gridArgs, toolContext),
    ).rejects.toThrow();
    expect(mocks.localTaskPost).toHaveBeenCalledTimes(2);
  });

  it("answers processing while the searches run, and collects them on a repeat without buying them again", async () => {
    mocks.fetchLocalSerpTaskResult.mockResolvedValue({ status: "pending" });

    vi.useFakeTimers();
    const first = getLocalRankGridTool.handler(gridArgs, toolContext);
    await vi.runAllTimersAsync();
    expect((await first).structuredContent).toMatchObject({
      status: "processing",
      pointsReady: 0,
      pointsTotal: 9,
    });

    completeTasks([{ rank_absolute: 2, cid: "123" }]);
    const repeat = await getLocalRankGridTool.handler(gridArgs, toolContext);
    expect(repeat.structuredContent).toMatchObject({
      status: "completed",
      summary: { pointsFound: 9 },
    });
    expect(mocks.localTaskPost).toHaveBeenCalledTimes(1);
  });

  it("posts its own searches for a grid with different arguments", async () => {
    await getLocalRankGridTool.handler(gridArgs, toolContext);
    await getLocalRankGridTool.handler(
      { ...gridArgs, keyword: "tea" },
      toolContext,
    );

    expect(mocks.localTaskPost).toHaveBeenCalledTimes(2);
  });
});

describe("list_business_categories", () => {
  const categories = [
    { category: "pizza_restaurant", businessCount: 120 },
    { category: "plumber", businessCount: 90 },
  ];

  it("caches the full list and filters it in memory", async () => {
    mocks.fetchBusinessListingsCategories.mockResolvedValue({
      data: categories,
      billing: { path: [], costUsd: 0 },
    });

    const result = await listBusinessCategoriesTool.handler(
      { projectId: "project_1", query: "PIZZA" },
      toolContext,
    );

    // Free endpoint: must never touch the metered client (a zero-credit org
    // would otherwise be refused by the credit gate).
    expect(mocks.createDataforseoClient).not.toHaveBeenCalled();
    expect(mocks.setCached).toHaveBeenCalledTimes(1);
    expect(result.structuredContent.categories).toEqual([
      { category: "pizza_restaurant", businessCount: 120 },
    ]);
    expect(textContent(result)).toContain("pizza_restaurant | 120");
  });
});
