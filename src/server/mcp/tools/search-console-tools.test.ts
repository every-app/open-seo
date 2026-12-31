import { beforeEach, describe, expect, it, vi } from "vitest";
import { GscApiError, GscNotConnectedError } from "@/server/lib/gscErrors";
import {
  getSearchConsolePerformanceTool,
  inspectUrlsTool,
} from "./search-console-tools";
import { makeToolContext, textContent } from "./tool-test-support";

const mocks = vi.hoisted(() => ({
  getAccessibleProject: vi.fn(),
  hasGoogleOAuthConfig: vi.fn(),
  GscService: {
    getPerformance: vi.fn(),
    inspectUrls: vi.fn(),
  },
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/features/audit/repositories/auditResultsQueries", () => ({
  latestPageMetadata: async () => [],
}));
vi.mock("@/server/features/google/oauth-config", () => ({
  hasGoogleOAuthConfig: mocks.hasGoogleOAuthConfig,
}));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: {
    getAccessibleProject: mocks.getAccessibleProject,
  },
}));
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: mocks.GscService,
}));
const toolContext = makeToolContext();

const gscRow = (position: number, impressions = 100) => ({
  keys: [`q${position}`],
  clicks: 1,
  impressions,
  ctr: 0.041237113402061855,
  position,
});

beforeEach(() => {
  mocks.getAccessibleProject.mockResolvedValue({
    id: "project_1",
    locationCode: 2840,
    languageCode: "en",
  });
  mocks.hasGoogleOAuthConfig.mockResolvedValue(true);
});

describe("get_search_console_performance", () => {
  it("returns performance rows on success and passes filters through", async () => {
    mocks.GscService.getPerformance.mockResolvedValue({
      siteUrl: "https://example.com/",
      connectedBy: "alice@example.com",
      request: {
        dimensions: ["query"],
        startDate: "2026-04-27",
        endDate: "2026-05-25",
        rowLimit: 1000,
      },
      rows: [
        {
          keys: ["seo tools"],
          clicks: 12,
          impressions: 300,
          ctr: 0.04,
          position: 7.5,
        },
      ],
    });
    const result = await getSearchConsolePerformanceTool.handler(
      {
        projectId: "project_1",
        dimensions: ["query"],
        filters: [
          {
            dimension: "page",
            operator: "equals",
            expression: "https://example.com/x",
          },
        ],
      },
      toolContext,
    );

    expect(mocks.GscService.getPerformance).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: "project_1",
        filters: [
          {
            dimension: "page",
            operator: "equals",
            expression: "https://example.com/x",
          },
        ],
      }),
    );
    expect(result.structuredContent).toMatchObject({
      ok: true,
      siteUrl: "https://example.com/",
      rowCount: 1,
    });
    const text = result.content?.[0];
    expect(text?.type === "text" && text.text).toContain(
      "key | clicks | impressions | CTR | position",
    );
    expect(text?.type === "text" && text.text).toContain("seo tools");
    expect(text?.type === "text" && text.text).toContain("4.0%");
  });

  it("applies position/impression filters server-side over Google's largest page and paginates in Google row space", async () => {
    mocks.GscService.getPerformance.mockResolvedValue({
      siteUrl: "https://example.com/",
      connectedBy: "alice@example.com",
      request: {
        dimensions: ["query"],
        startDate: "2026-04-27",
        endDate: "2026-05-25",
        rowLimit: 25000,
        startRow: 10,
      },
      rows: [
        gscRow(2),
        gscRow(7),
        gscRow(12, 5),
        gscRow(15),
        gscRow(18),
        gscRow(30),
      ],
    });

    const result = await getSearchConsolePerformanceTool.handler(
      {
        projectId: "project_1",
        rowLimit: 2,
        startRow: 10,
        minPosition: 5,
        maxPosition: 20,
        minImpressions: 50,
      },
      toolContext,
    );

    expect(mocks.GscService.getPerformance).toHaveBeenCalledWith(
      // Low-click rows sit past Google's first 1,000 (sorted by clicks).
      expect.objectContaining({ rowLimit: 25000, startRow: 10 }),
    );
    expect(mocks.GscService.getPerformance).toHaveBeenCalledWith(
      expect.not.objectContaining({ minPosition: 5 }),
    );
    expect(result.structuredContent).toMatchObject({
      rowCount: 2,
      rows: [
        { keys: ["q7"], ctr: 0.0412, position: 7 },
        { keys: ["q15"], ctr: 0.0412, position: 15 },
      ],
      hasMore: true,
      // q15 was Google row index 3 of this window; next page starts after it.
      nextStartRow: 14,
    });
  });

  it("surfaces a not-connected message with a connect URL", async () => {
    mocks.GscService.getPerformance.mockRejectedValue(
      new GscNotConnectedError("project_1"),
    );
    const result = await getSearchConsolePerformanceTool.handler(
      { projectId: "project_1" },
      toolContext,
    );

    expect(result.structuredContent).toMatchObject({
      ok: false,
      reason: "not_connected",
    });
    const first = result.content[0];
    expect(first.type).toBe("text");
    expect(first.type === "text" && first.text).toContain(
      "/p/project_1/search-performance",
    );
  });

  it("renders an api_error with a reconnect URL on a GSC API failure", async () => {
    mocks.GscService.getPerformance.mockRejectedValue(
      new GscApiError(403, "no access"),
    );
    const result = await getSearchConsolePerformanceTool.handler(
      { projectId: "project_1" },
      toolContext,
    );

    expect(result.structuredContent).toMatchObject({
      ok: false,
      reason: "api_error",
    });
    const first = result.content[0];
    expect(first.type === "text" && first.text).toContain(
      "/p/project_1/search-performance",
    );
  });

  it("points to API setup instead of reconnect when the API is disabled", async () => {
    mocks.GscService.getPerformance.mockRejectedValue(
      new GscApiError(403, "denied", "SERVICE_DISABLED"),
    );
    const result = await getSearchConsolePerformanceTool.handler(
      { projectId: "project_1" },
      toolContext,
    );

    const first = result.content[0];
    expect(first.type === "text" && first.text).toContain("isn't enabled");
    expect(first.type === "text" && first.text).not.toContain("reconnect");
  });

  it("says how to fix a webMultimodal request Google rejects", async () => {
    mocks.GscService.getPerformance.mockRejectedValue(
      new GscApiError(400, "Search Console API error (400): bad request"),
    );
    const result = await getSearchConsolePerformanceTool.handler(
      { projectId: "project_1", type: "webMultimodal" },
      toolContext,
    );
    expect(result.structuredContent).toMatchObject({
      ok: false,
      reason: "invalid_request",
    });
    expect(textContent(result)).toContain("pass dimensions without 'query'");
    expect(textContent(result)).not.toContain("reconnect");
  });

  it("forwards scope 'generativeAi' and labels it in the response", async () => {
    mocks.GscService.getPerformance.mockResolvedValue({
      siteUrl: "https://example.com/",
      connectedBy: "alice@example.com",
      request: {
        dimensions: ["page"],
        scope: "generativeAi",
        startDate: "2026-11-01",
        endDate: "2026-11-30",
        rowLimit: 250,
      },
      rows: [
        {
          keys: ["https://example.com/guide"],
          clicks: 420,
          impressions: 12500,
          ctr: 0.0336,
        },
      ],
    });
    const result = await getSearchConsolePerformanceTool.handler(
      { projectId: "project_1", scope: "generativeAi", dimensions: ["page"] },
      toolContext,
    );
    expect(mocks.GscService.getPerformance).toHaveBeenCalledWith(
      expect.objectContaining({ scope: "generativeAi", dimensions: ["page"] }),
    );
    expect(result.structuredContent).toMatchObject({
      ok: true,
      scope: "generativeAi",
      rowCount: 1,
    });
    expect(textContent(result)).toContain("generativeAi");
  });

  it.each<
    [
      string,
      Partial<Parameters<typeof getSearchConsolePerformanceTool.handler>[0]>,
    ]
  >([
    [
      "searchAppearance with another dimension",
      { dimensions: ["query", "searchAppearance"] },
    ],
    [
      "brandedClassification with a query filter",
      {
        dimensions: ["brandedClassification"],
        filters: [
          { dimension: "query", operator: "contains", expression: "seo" },
        ],
      },
    ],
    ["a half-specified explicit date range", { startDate: "2026-01-01" }],
    [
      "generativeAi on an unsupported search type",
      { scope: "generativeAi", type: "googleNews" },
    ],
    [
      "generativeAi with query dimension",
      { scope: "generativeAi", dimensions: ["query"] },
    ],
    [
      "generativeAi with a position filter",
      { scope: "generativeAi", dimensions: ["page"], minPosition: 5 },
    ],
    [
      "generativeAi on Discover with device",
      { scope: "generativeAi", type: "discover", dimensions: ["device"] },
    ],
  ])("rejects %s before calling Google", async (_label, patch) => {
    const result = await getSearchConsolePerformanceTool.handler(
      { projectId: "project_1", ...patch },
      toolContext,
    );
    expect(result.structuredContent).toMatchObject({
      ok: false,
      reason: "invalid_request",
    });
    expect(mocks.GscService.getPerformance).not.toHaveBeenCalled();
  });

  it("returns a setup message in self-hosted mode without a Google client", async () => {
    mocks.hasGoogleOAuthConfig.mockResolvedValue(false);
    const result = await getSearchConsolePerformanceTool.handler(
      { projectId: "project_1" },
      toolContext,
    );

    expect(result.structuredContent).toMatchObject({
      reason: "gsc_oauth_not_configured",
    });
    expect(mocks.GscService.getPerformance).not.toHaveBeenCalled();
  });
});

describe("inspect_urls", () => {
  it("inspects multiple URLs and reports partial failures inline", async () => {
    mocks.GscService.inspectUrls.mockResolvedValue({
      siteUrl: "sc-domain:example.com",
      connectedBy: "alice@example.com",
      results: [
        {
          url: "https://example.com/a",
          result: {
            indexStatusResult: {
              verdict: "PASS",
              coverageState: "Indexed",
              robotsTxtState: "ALLOWED",
              lastCrawlTime: "2026-08-21T04:12:39Z",
              googleCanonical: "https://example.com/a",
              userCanonical: "https://example.com/a?utm_source=x",
              crawledAs: "MOBILE",
              referringUrls: ["https://example.com/"],
            },
            mobileUsabilityResult: { verdict: "PASS" },
            richResultsResult: { verdict: "PASS" },
          },
        },
        {
          url: "https://example.com/bad",
          result: null,
          error: "Search Console API error (400)",
        },
      ],
    });
    const result = await inspectUrlsTool.handler(
      {
        projectId: "project_1",
        urls: ["https://example.com/a", "https://example.com/bad"],
      },
      toolContext,
    );

    expect(mocks.GscService.inspectUrls).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: "project_1",
        urls: ["https://example.com/a", "https://example.com/bad"],
      }),
    );
    expect(result.structuredContent).toMatchObject({
      ok: true,
      siteUrl: "sc-domain:example.com",
    });
    // Text-only clients see nothing but this block, so every inspection field
    // Google returned has to land in it — including the canonical mismatch.
    const text = textContent(result);
    expect(text).toContain("PASS");
    expect(text).toContain("robots.txt: ALLOWED");
    expect(text).toContain("last crawl: 2026-08-21T04:12:39Z");
    expect(text).toContain("crawled as: MOBILE");
    expect(text).toContain(
      "canonical: MISMATCH — Google selected https://example.com/a, page declares https://example.com/a?utm_source=x",
    );
    expect(text).toContain("mobile usability: PASS · rich results: PASS");
    expect(text).toContain("referring URLs: https://example.com/");
    // Fields Google didn't return are dropped, not printed as empty labels.
    expect(text).not.toContain("sitemaps:");
    expect(text).toContain("error:");
  });

  it("surfaces a not-connected message from inspect_urls", async () => {
    mocks.GscService.inspectUrls.mockRejectedValue(
      new GscNotConnectedError("project_1"),
    );
    const result = await inspectUrlsTool.handler(
      { projectId: "project_1", urls: ["https://example.com/a"] },
      toolContext,
    );

    expect(result.structuredContent).toMatchObject({
      ok: false,
      reason: "not_connected",
    });
  });

  it("returns a setup message for inspect_urls in self-hosted mode without a Google client", async () => {
    mocks.hasGoogleOAuthConfig.mockResolvedValue(false);
    const result = await inspectUrlsTool.handler(
      { projectId: "project_1", urls: ["https://example.com/a"] },
      toolContext,
    );

    expect(result.structuredContent).toMatchObject({
      reason: "gsc_oauth_not_configured",
    });
    expect(mocks.GscService.inspectUrls).not.toHaveBeenCalled();
  });
});
