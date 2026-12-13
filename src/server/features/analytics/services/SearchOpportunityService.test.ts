import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeGa4ReportResult } from "@/server/features/ga4/services/ga4-test-fixtures";
import { SearchOpportunityService } from "./SearchOpportunityService";

const mocks = vi.hoisted(() => ({
  getProjectAnalytics: vi.fn(),
  getPosthogLandingPages: vi.fn(),
  getPlausibleLandingPages: vi.fn(),
  getGscConnection: vi.fn(),
  getPerformance: vi.fn(),
  runGa4Report: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock(
  "@/server/features/analytics/services/AnalyticsConnectionService",
  () => ({
    AnalyticsConnectionService: {
      getProjectAnalytics: mocks.getProjectAnalytics,
    },
  }),
);
vi.mock("@/server/features/posthog/services/PosthogReportingService", () => ({
  PosthogReportingService: {
    getOrganicLandingPages: mocks.getPosthogLandingPages,
  },
}));
vi.mock(
  "@/server/features/plausible/services/PlausibleReportingService",
  () => ({
    PlausibleReportingService: {
      getOrganicLandingPages: mocks.getPlausibleLandingPages,
    },
  }),
);
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: {
    getConnection: mocks.getGscConnection,
    getPerformance: mocks.getPerformance,
  },
}));
vi.mock("@/server/features/ga4/services/Ga4ReportingService", () => ({
  Ga4ReportingService: { runReport: mocks.runGa4Report },
}));

const ga4Result = makeGa4ReportResult({
  rows: [
    {
      hostName: "example.com",
      landingPage: "/High-Value/?utm_source=x",
      sessions: 100,
      activeUsers: 90,
      engagedSessions: 80,
      engagementRate: 0.8,
      keyEvents: 10,
      sessionKeyEventRate: 0.1,
      transactions: 2,
      purchaseRevenue: 500,
    },
    {
      hostName: "example.com",
      landingPage: "/other/",
      sessions: 10,
      activeUsers: 9,
      engagedSessions: 5,
      engagementRate: 0.5,
      keyEvents: 1,
      sessionKeyEventRate: 0.02,
      transactions: 0,
      purchaseRevenue: 0,
    },
  ],
  rowCount: 2,
  totalRowCount: 2,
});

describe("SearchOpportunityService", () => {
  beforeEach(() => {
    mocks.getProjectAnalytics.mockResolvedValue({
      provider: "google_analytics",
      timeZone: "America/New_York",
    });
    mocks.getGscConnection.mockResolvedValue({
      siteUrl: "https://example.com/",
    });
    mocks.runGa4Report.mockResolvedValue(ga4Result);
  });

  it("loads landing pages before Search Console has answered", async () => {
    let finish!: () => void;
    mocks.getPerformance.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () =>
          resolve({ siteUrl: "https://example.com/", request: {}, rows: [] });
      }),
    );
    const pending = SearchOpportunityService.getOpportunities({
      projectId: "project_1",
    });
    await vi.waitFor(() => expect(mocks.runGa4Report).toHaveBeenCalledOnce());
    finish();
    expect((await pending).totalCandidateRows).toBe(0);
  });

  it("normalizes URLs, scores joined candidates, and leaves unmatched pages unscored", async () => {
    mocks.getPerformance.mockResolvedValue({
      siteUrl: "https://example.com/",
      request: {},
      rows: [
        {
          keys: ["https://EXAMPLE.com/High-Value/?ref=gsc"],
          clicks: 10,
          impressions: 1_000,
          ctr: 0.01,
          position: 6,
        },
        {
          keys: ["https://example.com/other"],
          clicks: 5,
          impressions: 500,
          ctr: 0.01,
          position: 12,
        },
        {
          keys: ["https://example.com/no-analytics"],
          clicks: 1,
          impressions: 2_000,
          ctr: 0.0005,
          position: 8,
        },
        {
          keys: ["https://example.com/top-result"],
          clicks: 100,
          impressions: 3_000,
          ctr: 0.03,
          position: 2,
        },
      ],
    });
    const result = await SearchOpportunityService.getOpportunities(
      { projectId: "project_1" },
      { now: new Date("2026-08-06T12:00:00Z") },
    );

    expect(mocks.getPerformance).toHaveBeenCalledWith(
      expect.objectContaining({
        startDate: "2026-07-07",
        endDate: "2026-08-03",
        dimensions: ["page"],
        rowLimit: 1_000,
      }),
    );
    expect(mocks.runGa4Report).toHaveBeenCalledWith(
      expect.objectContaining({
        startDate: "2026-07-07",
        endDate: "2026-08-03",
        kind: "landing_pages",
      }),
    );
    expect(result.totalCandidateRows).toBe(3);
    expect(result.coverage).toMatchObject({
      matchedRows: 2,
      unmatchedGscRows: 1,
    });
    expect(result.rows[0]).toMatchObject({
      page: "https://EXAMPLE.com/High-Value/?ref=gsc",
      normalizedPage: "example.com/High-Value",
      joinStatus: "joined",
      score: 100,
    });
    expect(
      result.rows.find((row) => row.joinStatus === "gsc_only"),
    ).toMatchObject({
      analytics: null,
      score: null,
      scoreComponents: null,
    });
    expect(result.scoring.businessValueMetric).toBe("sessionKeyEventRate");
    expect(result.warnings).toContain("source_time_zones_differ");
  });

  it("uses engagement rate when all joined rows have zero key events", async () => {
    mocks.getPerformance.mockResolvedValue({
      siteUrl: "https://example.com/",
      request: {},
      rows: [
        {
          keys: ["https://example.com/other"],
          clicks: 1,
          impressions: 100,
          ctr: 0.01,
          position: 10,
        },
      ],
    });
    mocks.runGa4Report.mockResolvedValue({
      ...ga4Result,
      rows: [{ ...ga4Result.rows[1], keyEvents: 0, sessionKeyEventRate: 0 }],
      rowCount: 1,
      totalRowCount: 1,
    });
    const result = await SearchOpportunityService.getOpportunities({
      projectId: "project_1",
    });
    expect(result.scoring).toMatchObject({
      engagementFallback: true,
      businessValueMetric: "engagementRate",
    });
  });

  it("does not join GA4 rows without a landing page to the homepage", async () => {
    mocks.getPerformance.mockResolvedValue({
      siteUrl: "https://example.com/",
      request: {},
      rows: [
        {
          keys: ["https://example.com/"],
          clicks: 1,
          impressions: 100,
          ctr: 0.01,
          position: 10,
        },
      ],
    });
    mocks.runGa4Report.mockResolvedValue({
      ...ga4Result,
      rows: ["", "(not set)"].map((landingPage) => ({
        ...ga4Result.rows[1],
        landingPage,
      })),
    });
    const result = await SearchOpportunityService.getOpportunities({
      projectId: "project_1",
    });
    expect(result.rows[0]?.joinStatus).toBe("gsc_only");
  });

  it("flags a window where GA4 has no organic landing pages at all", async () => {
    mocks.getPerformance.mockResolvedValue({
      siteUrl: "https://example.com/",
      request: {},
      rows: [
        {
          keys: ["https://example.com/other"],
          clicks: 1,
          impressions: 100,
          ctr: 0.01,
          position: 10,
        },
      ],
    });
    mocks.runGa4Report.mockResolvedValue(
      makeGa4ReportResult({ rows: [], rowCount: 0, totalRowCount: 0 }),
    );
    const result = await SearchOpportunityService.getOpportunities({
      projectId: "project_1",
    });
    expect(result.warnings).toContain("analytics_no_organic_landing_pages");
  });

  it("joins PostHog landing pages and scores lower bounce rate higher", async () => {
    mocks.getProjectAnalytics.mockResolvedValue({
      provider: "posthog",
      timeZone: "America/Los_Angeles",
    });
    mocks.getPosthogLandingPages.mockResolvedValue({
      source: { id: "1", name: "Site" },
      request: { timeZone: "America/Los_Angeles" },
      rows: [
        {
          hostName: "example.com",
          landingPage: "/a",
          sessions: 50,
          bounceRate: 0.2,
        },
        {
          hostName: "example.com",
          landingPage: "/b",
          sessions: 50,
          bounceRate: 0.9,
        },
      ],
      totalRowCount: 2,
      warnings: [],
    });
    mocks.getPerformance.mockResolvedValue({
      siteUrl: "https://example.com/",
      request: {},
      rows: ["/a", "/b"].map((path) => ({
        keys: [`https://example.com${path}`],
        clicks: 1,
        impressions: 100,
        ctr: 0.01,
        position: 8,
      })),
    });

    const result = await SearchOpportunityService.getOpportunities({
      projectId: "project_1",
    });

    expect(mocks.runGa4Report).not.toHaveBeenCalled();
    expect(result.scoring.businessValueMetric).toBe("bounceRate");
    expect(result.source.analytics).toEqual({
      provider: "posthog",
      id: "1",
      name: "Site",
    });
    expect(result.rows[0]).toMatchObject({
      normalizedPage: "example.com/a",
      analytics: { sessions: 50, bounceRate: 0.2 },
    });
    expect(result.coverage.matchedRows).toBe(2);
  });

  it("joins a www Search Console page to Plausible, which records hostnames without www", async () => {
    mocks.getProjectAnalytics.mockResolvedValue({
      provider: "plausible",
      timeZone: "UTC",
    });
    mocks.getPlausibleLandingPages.mockResolvedValue({
      source: { id: "example.com", name: "example.com" },
      request: { timeZone: "UTC" },
      rows: [{ hostName: "example.com", landingPage: "/a", visits: 40 }],
      totalRowCount: 1,
      warnings: [],
    });
    mocks.getPerformance.mockResolvedValue({
      siteUrl: "https://www.example.com/",
      request: {},
      rows: [
        {
          keys: ["https://www.example.com/a"],
          clicks: 1,
          impressions: 100,
          ctr: 0.01,
          position: 8,
        },
      ],
    });

    const result = await SearchOpportunityService.getOpportunities({
      projectId: "project_1",
    });

    expect(result.rows[0]?.analytics).toMatchObject({ visits: 40 });
    expect(result.coverage.matchedRows).toBe(1);
  });

  it("anchors the shared default range to the GA4 property date", async () => {
    mocks.getProjectAnalytics.mockResolvedValue({
      provider: "google_analytics",
      timeZone: "America/Los_Angeles",
    });
    mocks.getPerformance.mockResolvedValue({
      siteUrl: "https://example.com/",
      request: {},
      rows: [],
    });

    await SearchOpportunityService.getOpportunities(
      { projectId: "project_1" },
      { now: new Date("2026-08-06T01:00:00Z") },
    );

    expect(mocks.getPerformance).toHaveBeenCalledWith(
      expect.objectContaining({
        startDate: "2026-07-06",
        endDate: "2026-08-02",
      }),
    );
    expect(mocks.runGa4Report).toHaveBeenCalledWith(
      expect.objectContaining({
        startDate: "2026-07-06",
        endDate: "2026-08-02",
      }),
    );
  });
});
