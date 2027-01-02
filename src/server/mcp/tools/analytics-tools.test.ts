/* eslint-disable max-lines, max-lines-per-function -- one spec covers every analytics MCP tool */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeGa4ReportResult } from "@/server/features/ga4/services/ga4-test-fixtures";
import {
  AnalyticsErrorCode,
  AnalyticsReportError,
} from "@/server/lib/analyticsErrors";
import { GscApiError } from "@/server/lib/gscErrors";
import * as tools from "./analytics-tools";
import { makeToolContext, textContent } from "./tool-test-support";

const mocks = vi.hoisted(() => ({
  getProjectAnalytics: vi.fn(),
  getPosthogLandingPages: vi.fn(),
  getUmamiOverview: vi.fn(),
  getMatomoOverview: vi.fn(),
  getMatomoLandingPages: vi.fn(),
  runReport: vi.fn(),
  getOrganicOverview: vi.fn(),
  getMeasurementHealth: vi.fn(),
  getOpportunities: vi.fn(),
  getAccessibleProject: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/features/audit/repositories/auditResultsQueries", () => ({
  latestPageMetadata: async () => [],
}));
vi.mock(
  "@/server/features/analytics/services/AnalyticsConnectionService",
  () => ({
    AnalyticsConnectionService: {
      getProjectAnalytics: mocks.getProjectAnalytics,
    },
  }),
);
vi.mock("@/server/features/ga4/services/Ga4ReportingService", () => ({
  Ga4ReportingService: {
    runReport: mocks.runReport,
  },
}));
vi.mock("@/server/features/ga4/services/Ga4OrganicOverviewService", () => ({
  Ga4OrganicOverviewService: {
    getOrganicOverview: mocks.getOrganicOverview,
  },
}));
vi.mock("@/server/features/ga4/services/Ga4MeasurementHealthService", () => ({
  Ga4MeasurementHealthService: {
    getMeasurementHealth: mocks.getMeasurementHealth,
  },
}));
vi.mock(
  "@/server/features/analytics/services/SearchOpportunityService",
  () => ({
    SearchOpportunityService: { getOpportunities: mocks.getOpportunities },
  }),
);
vi.mock("@/server/features/posthog/services/PosthogReportingService", () => ({
  PosthogReportingService: {
    getOrganicLandingPages: mocks.getPosthogLandingPages,
  },
}));
vi.mock("@/server/features/umami/services/UmamiReportingService", () => ({
  UmamiReportingService: { getOrganicOverview: mocks.getUmamiOverview },
}));
vi.mock("@/server/features/matomo/services/MatomoReportingService", () => ({
  MatomoReportingService: {
    getOrganicOverview: mocks.getMatomoOverview,
    getOrganicLandingPages: mocks.getMatomoLandingPages,
  },
}));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: {
    getAccessibleProject: mocks.getAccessibleProject,
  },
}));

const toolContext = makeToolContext();
const page = { projectId: "project_1", limit: 100, offset: 0 };

describe("Analytics MCP tools on a Google Analytics project", () => {
  beforeEach(() => {
    mocks.getProjectAnalytics.mockResolvedValue({
      provider: "google_analytics",
    });
    mocks.runReport.mockResolvedValue(
      makeGa4ReportResult({
        rowCount: 1,
        totalRowCount: 1,
        rows: [{ hostName: "example.com", sessions: 5 }],
      }),
    );
    mocks.getAccessibleProject.mockResolvedValue({ id: "project_1" });
  });

  // Each tool maps its public input onto the shared report input: fixed
  // `kind`, forced channels, and the per-report breakdown key.
  it.each([
    [
      "landing_pages",
      () =>
        tools.getAnalyticsOrganicLandingPagesTool.handler(page, toolContext),
      { kind: "landing_pages", channel: "organic_search" },
    ],
    [
      "page_performance",
      () =>
        tools.getGoogleAnalyticsPagePerformanceTool.handler(
          { ...page, includeDate: true, channel: "all" },
          toolContext,
        ),
      { kind: "page_performance", includeDate: true, channel: "all" },
    ],
    [
      "key_events",
      () =>
        tools.getAnalyticsConversionsTool.handler(
          {
            ...page,
            breakdown: "event_and_landing_page",
            channel: "organic_search",
            comparePreviousPeriod: false,
          },
          toolContext,
        ),
      {
        kind: "key_events",
        breakdown: "event_and_landing_page",
        channel: "organic_search",
        comparePreviousPeriod: false,
      },
    ],
    [
      "traffic_acquisition",
      () =>
        tools.getAnalyticsTrafficAcquisitionTool.handler(
          { ...page, breakdown: "campaign", comparePreviousPeriod: false },
          toolContext,
        ),
      {
        kind: "traffic_acquisition",
        channel: "all",
        acquisitionBreakdown: "campaign",
        comparePreviousPeriod: false,
      },
    ],
    [
      "ecommerce_performance",
      () =>
        tools.getGoogleAnalyticsEcommercePerformanceTool.handler(
          {
            ...page,
            breakdown: "landing_page",
            channel: "organic_search",
            onlyWithTransactions: true,
          },
          toolContext,
        ),
      {
        kind: "ecommerce_performance",
        channel: "organic_search",
        ecommerceBreakdown: "landing_page",
        ecommerceOnlyWithTransactions: true,
        onlyWithTransactions: true,
      },
    ],
    [
      "site_search",
      () => tools.getGoogleAnalyticsSiteSearchTool.handler(page, toolContext),
      { kind: "site_search", channel: "all" },
    ],
    [
      "audience_breakdown",
      () =>
        tools.getGoogleAnalyticsAudienceBreakdownTool.handler(
          {
            ...page,
            breakdown: "country",
            channel: "all",
            comparePreviousPeriod: false,
          },
          toolContext,
        ),
      {
        kind: "audience_breakdown",
        channel: "all",
        audienceBreakdown: "country",
        comparePreviousPeriod: false,
      },
    ],
  ] as const)(
    "maps the %s tool onto its fixed report input",
    async (_kind, run, input) => {
      const result = await run();

      expect(mocks.runReport).toHaveBeenCalledExactlyOnceWith({
        ...page,
        ...input,
      });
      expect(result.structuredContent).toMatchObject({
        status: "ok",
        rowCount: 1,
        meta: { projectId: "project_1" },
      });
    },
  );

  it("returns stable connection errors without leaking upstream details", async () => {
    mocks.runReport.mockRejectedValue(
      new AnalyticsReportError(
        AnalyticsErrorCode.Ga4ReconnectRequired,
        "The Google Analytics connection has expired or was revoked.",
      ),
    );

    const result = await tools.getAnalyticsConversionsTool.handler(
      {
        ...page,
        breakdown: "event",
        channel: "organic_search",
        comparePreviousPeriod: false,
      },
      toolContext,
    );

    expect(result.structuredContent).toMatchObject({
      status: "error",
      error: {
        code: "ga4_reconnect_required",
        actionUrl:
          "https://open-seo.test/p/project_1/settings/integrations#analytics",
      },
    });
  });

  it("returns the cross-source opportunity envelope and renders ranked rows", async () => {
    mocks.getOpportunities.mockResolvedValue({
      status: "ok",
      rowCount: 2,
      totalCandidateRows: 2,
      source: { analytics: { provider: "google_analytics" } },
      scoring: {
        businessValueMetric: "sessionKeyEventRate",
        engagementFallback: false,
      },
      request: {
        dateRange: { startDate: "2026-07-01", endDate: "2026-07-28" },
      },
      rows: [
        {
          page: "https://example.com/a",
          clicks: 12,
          impressions: 900,
          ctr: 0.013,
          position: 8.4,
          joinStatus: "joined",
          analytics: { sessions: 40, keyEvents: 3, engagementRate: 0.62 },
          score: 90,
        },
        {
          page: "https://example.com/b",
          clicks: 1,
          impressions: 120,
          ctr: 0.008,
          position: 14,
          joinStatus: "gsc_only",
          analytics: null,
          score: null,
        },
      ],
      coverage: { matchedRows: 1 },
      warnings: [],
    });
    const { getSearchOpportunitiesTool } = tools;
    const result = await getSearchOpportunitiesTool.handler(
      { projectId: "project_1", limit: 25 },
      toolContext,
    );
    expect(mocks.getOpportunities).toHaveBeenCalledWith({
      projectId: "project_1",
      limit: 25,
    });
    expect(result.structuredContent).toMatchObject({
      status: "ok",
      rowCount: 2,
      totalCandidateRows: 2,
    });
    expect(textContent(result)).toEqual(
      [
        "Search opportunities for 2026-07-01 through 2026-07-28: 2 returned from 2 candidates. 1 candidates matched Google Analytics landing pages.",
        "score | page | position | impressions | clicks | CTR | sessions | keyEvents | engagementRate | match",
        "90 | https://example.com/a | 8.4 | 900 | 12 | 1.3% | 40 | 3 | 0.62 | joined",
        "— | https://example.com/b | 14.0 | 120 | 1 | 0.8% | — | — | — | gsc_only",
      ].join("\n"),
    );
  });

  it("explains a window with no organic landing pages", async () => {
    mocks.getOpportunities.mockResolvedValue({
      status: "ok",
      rowCount: 0,
      totalCandidateRows: 0,
      source: { analytics: { provider: "posthog" } },
      scoring: {
        businessValueMetric: "bounceRate",
        engagementFallback: false,
      },
      request: {
        dateRange: { startDate: "2026-09-17", endDate: "2026-10-14" },
      },
      rows: [],
      coverage: { matchedRows: 0 },
      warnings: ["analytics_no_organic_landing_pages"],
    });

    const result = await tools.getSearchOpportunitiesTool.handler(
      { projectId: "project_1", limit: 25 },
      toolContext,
    );

    expect(textContent(result)).toContain(
      "PostHog's landing pages carry no conversions, so scores use bounce rate",
    );
    expect(textContent(result)).toContain(
      "PostHog recorded no organic landing pages from 2026-09-17 through 2026-10-14",
    );
  });

  it("reports a disabled Search Console API instead of asking to reconnect", async () => {
    mocks.getOpportunities.mockRejectedValue(
      new GscApiError(403, "denied", "SERVICE_DISABLED"),
    );

    const result = await tools.getSearchOpportunitiesTool.handler(
      { projectId: "project_1", limit: 25 },
      toolContext,
    );

    expect(result.structuredContent).toMatchObject({
      status: "error",
      error: { code: "gsc_api_disabled" },
    });
  });

  it("renders measurement-health issues and the stream inventory", async () => {
    mocks.getMeasurementHealth.mockResolvedValue({
      status: "ok",
      summary: { webStreamCount: 1, keyEventCount: 1, issueCount: 1 },
      issues: ["site_search_measurement_disabled"],
      webStreams: [
        {
          streamId: "111",
          displayName: "Example site",
          measurementId: "G-ABC123",
          defaultUri: "https://example.com",
          enhancedMeasurement: {
            streamEnabled: true,
            siteSearchEnabled: false,
          },
        },
      ],
      otherStreams: [],
      keyEvents: [{ eventName: "purchase", countingMethod: "ONCE_PER_EVENT" }],
      customDefinitions: {
        dimensions: [
          { parameterName: "plan", displayName: "Plan", scope: "EVENT" },
        ],
        metrics: [],
      },
    });
    const { getGoogleAnalyticsMeasurementHealthTool } = tools;
    const result = await getGoogleAnalyticsMeasurementHealthTool.handler(
      { projectId: "project_1" },
      toolContext,
    );
    expect(textContent(result)).toEqual(
      [
        "Measurement health: 1 web stream(s), 1 key event(s), and 1 diagnostic issue(s). Issues: site_search_measurement_disabled.",
        "Web streams:",
        "streamId | displayName | measurementId | defaultUri | enhancedMeasurement | siteSearch",
        "111 | Example site | G-ABC123 | https://example.com | yes | no",
        "Key events:",
        "eventName | countingMethod | custom",
        "purchase | ONCE_PER_EVENT | no",
        "Custom dimensions:",
        "parameterName | displayName | scope",
        "plan | Plan | EVENT",
      ].join("\n"),
    );
  });

  it("renders report diagnostics and previous-period deltas", async () => {
    mocks.runReport.mockResolvedValue(
      makeGa4ReportResult({
        rowCount: 1,
        totalRowCount: 1,
        rows: [{ sessionDefaultChannelGroup: "Organic Search", sessions: 120 }],
        request: {
          reportKind: "traffic_acquisition",
          channel: "all",
          dimensions: ["sessionDefaultChannelGroup"],
          metrics: ["sessions"],
        },
        diagnostics: [
          {
            code: "attribution_not_set_share_high",
            severity: "warning",
            message: "A notable share of sessions has no source/medium.",
            evidence: { sessions: 30, totalSessions: 150, share: 0.2 },
          },
        ],
        comparison: {
          previousDateRange: {
            startDate: "2026-06-11",
            endDate: "2026-07-08",
          },
          dimensions: ["sessionDefaultChannelGroup"],
          metrics: ["sessions"],
          rows: [
            {
              dimensions: { sessionDefaultChannelGroup: "Organic Search" },
              metrics: {
                sessions: {
                  current: 120,
                  previous: 100,
                  absoluteChange: 20,
                  percentChange: 0.2,
                },
              },
            },
          ],
          coverage: {
            complete: true,
            current: { fetchedRowCount: 1, totalRowCount: 1 },
            previous: { fetchedRowCount: 1, totalRowCount: 1 },
          },
          reportMetadata: {
            hasLimitedData: false,
            current: makeGa4ReportResult().reportMetadata,
            previous: makeGa4ReportResult().reportMetadata,
          },
          quota: null,
        },
      }),
    );

    const result = await tools.getAnalyticsTrafficAcquisitionTool.handler(
      {
        projectId: "project_1",
        breakdown: "channel_group",
        comparePreviousPeriod: true,
        limit: 100,
        offset: 0,
      },
      toolContext,
    );

    expect(textContent(result)).toEqual(
      [
        "Traffic acquisition: 1 of 1 rows for 2026-07-09 through 2026-08-05.",
        "sessionDefaultChannelGroup | sessions",
        "Organic Search | 120",
        "Diagnostics:",
        "severity | code | message | evidence",
        'warning | attribution_not_set_share_high | A notable share of sessions has no source/medium. | {"sessions":30,"totalSessions":150,"share":0.2}',
        "Compared with 2026-06-11 through 2026-07-08 (current vs previous):",
        "sessionDefaultChannelGroup | sessions",
        "Organic Search | 120 vs 100 (+20.0%)",
      ].join("\n"),
    );
  });

  it("renders the requested overview trend series and its diagnostics", async () => {
    mocks.getOrganicOverview.mockResolvedValue({
      status: "ok",
      request: {
        resolvedDateRange: { startDate: "2026-07-09", endDate: "2026-08-05" },
        previousDateRange: { startDate: "2026-06-11", endDate: "2026-07-08" },
        trend: "weekly",
      },
      warnings: [],
      current: { sessions: 120, keyEvents: 2 },
      previous: { sessions: 100, keyEvents: 9 },
      reportMetadata: { hasLimitedData: false, reports: [] },
      comparison: {},
      trend: [
        { yearWeek: "202628", sessions: 60, keyEvents: 1 },
        { yearWeek: "202629", sessions: 60, keyEvents: 1 },
      ],
      diagnostics: [
        {
          code: "key_events_sharp_decline",
          severity: "warning",
          message: "Organic key events declined sharply.",
          evidence: { current: 2, previous: 9, percentChange: -0.78 },
        },
      ],
    });

    const result = await tools.getAnalyticsOrganicOverviewTool.handler(
      { projectId: "project_1", trend: "weekly" },
      toolContext,
    );

    const out = textContent(result);
    expect(out).toContain(
      "warning | key_events_sharp_decline | Organic key events declined sharply.",
    );
    expect(out).toContain("Weekly trend:");
    expect(out).toContain(
      "yearWeek | sessions | activeUsers | engagedSessions | engagementRate | keyEvents | transactions | purchaseRevenue",
    );
    expect(out).toContain("202628 | 60 | — | — | — | 1 | — | —");
    expect(out).toContain("202629 | 60 | — | — | — | 1 | — | —");
  });
});

describe("Analytics MCP tools on an Umami project", () => {
  beforeEach(() => {
    mocks.getProjectAnalytics.mockResolvedValue({ provider: "umami" });
    mocks.getAccessibleProject.mockResolvedValue({ id: "project_1" });
  });

  it("reads Umami's overview with its own metrics and daily trend", async () => {
    mocks.getUmamiOverview.mockResolvedValue({
      status: "ok",
      source: { provider: "umami", name: "Example" },
      request: {
        resolvedDateRange: { startDate: "2026-11-01", endDate: "2026-11-02" },
        previousDateRange: { startDate: "2026-10-30", endDate: "2026-10-31" },
        timeZone: "America/Chicago",
        trend: "daily",
      },
      definition: "Umami's Organic Search channel.",
      current: { visits: 20, bounceRate: 0.25 },
      previous: { visits: 10, bounceRate: 0.5 },
      comparison: { visits: {}, bounceRate: {} },
      trend: [{ date: "2026-11-01", visitors: 6 }],
      warnings: [],
    });

    const result = await tools.getAnalyticsOrganicOverviewTool.handler(
      { projectId: "project_1", trend: "daily" },
      toolContext,
    );

    expect(mocks.getOrganicOverview).not.toHaveBeenCalled();
    const out = textContent(result);
    expect(out).toContain(
      "Organic overview from Umami website Example for 2026-11-01 through 2026-11-02",
    );
    expect(out).toContain("visits | 20 | 10");
    expect(out).toContain("2026-11-01 | 6");
  });
});

describe("Analytics MCP tools on a Matomo project", () => {
  beforeEach(() => {
    mocks.getProjectAnalytics.mockResolvedValue({ provider: "matomo" });
    mocks.getAccessibleProject.mockResolvedValue({ id: "project_1" });
  });

  it("reads Matomo's overview with its own metrics and weekly trend", async () => {
    mocks.getMatomoOverview.mockResolvedValue({
      status: "ok",
      source: { provider: "matomo", name: "Example" },
      request: {
        resolvedDateRange: { startDate: "2026-11-01", endDate: "2026-11-14" },
        previousDateRange: { startDate: "2026-10-18", endDate: "2026-10-31" },
        timeZone: "Europe/Bucharest",
        trend: "weekly",
      },
      definition: "Visits whose referrer type is Search Engines in Matomo.",
      current: { visits: 30, bounceRate: 0.4 },
      previous: { visits: 15, bounceRate: 0.6 },
      comparison: { visits: {}, bounceRate: {} },
      trend: [{ weekStart: "2026-11-02", visits: 12 }],
      warnings: [],
    });

    const result = await tools.getAnalyticsOrganicOverviewTool.handler(
      { projectId: "project_1", trend: "weekly" },
      toolContext,
    );

    expect(mocks.getOrganicOverview).not.toHaveBeenCalled();
    expect(mocks.getUmamiOverview).not.toHaveBeenCalled();
    expect(mocks.getMatomoOverview).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: "project_1", trend: "weekly" }),
    );
    const out = textContent(result);
    expect(out).toContain(
      "Organic overview from Matomo site Example for 2026-11-01 through 2026-11-14",
    );
    expect(out).toContain("visits | 30 | 15");
    expect(out).toContain("2026-11-02 | 12");
  });

  it("reads Matomo's organic landing pages instead of Google Analytics", async () => {
    mocks.getMatomoLandingPages.mockResolvedValue({
      status: "ok",
      source: { provider: "matomo", name: "Example" },
      request: {
        resolvedDateRange: { startDate: "2026-11-01", endDate: "2026-11-28" },
        timeZone: "Europe/Bucharest",
        dimensions: ["hostName", "landingPage"],
        metrics: ["visits"],
      },
      definition: "Visits whose referrer type is Search Engines in Matomo.",
      rowCount: 1,
      totalRowCount: 1,
      rows: [{ hostName: "example.com", landingPage: "/a", visits: 9 }],
      pageInfo: { offset: 0, limit: 100, hasMore: false, nextOffset: null },
      warnings: [],
    });

    const result = await tools.getAnalyticsOrganicLandingPagesTool.handler(
      page,
      toolContext,
    );

    expect(mocks.runReport).not.toHaveBeenCalled();
    expect(mocks.getMatomoLandingPages).toHaveBeenCalledTimes(1);
    const out = textContent(result);
    expect(out).toContain("Organic landing pages from Matomo site Example");
    expect(out).toContain("example.com | /a | 9");
  });

  it("refuses a Google Analytics-only option while Matomo is active", async () => {
    const result = await tools.getAnalyticsTrafficAcquisitionTool.handler(
      { ...page, breakdown: "channel_group", comparePreviousPeriod: true },
      toolContext,
    );

    expect(result.structuredContent).toMatchObject({
      status: "error",
      error: { code: "analytics_option_unsupported" },
    });
  });
});

describe("Analytics MCP tools on a PostHog project", () => {
  beforeEach(() => {
    mocks.getProjectAnalytics.mockResolvedValue({ provider: "posthog" });
    mocks.getAccessibleProject.mockResolvedValue({ id: "project_1" });
  });

  it("reads PostHog and says how it counted organic search", async () => {
    mocks.getPosthogLandingPages.mockResolvedValue({
      status: "ok",
      source: { provider: "posthog", name: "Example" },
      request: {
        resolvedDateRange: { startDate: "2026-11-01", endDate: "2026-11-28" },
        timeZone: "Europe/Berlin",
        dimensions: ["hostName", "landingPage"],
        metrics: ["sessions"],
      },
      definition: "PostHog's Organic Search channel.",
      rowCount: 1,
      totalRowCount: 1,
      rows: [{ hostName: "example.com", landingPage: "/a", sessions: 7 }],
      pageInfo: { offset: 0, limit: 100, hasMore: false, nextOffset: null },
      warnings: [],
    });

    const result = await tools.getAnalyticsOrganicLandingPagesTool.handler(
      page,
      toolContext,
    );

    expect(mocks.runReport).not.toHaveBeenCalled();
    expect(textContent(result)).toEqual(
      [
        "Organic landing pages from PostHog project Example: 1 of 1 rows for 2026-11-01 through 2026-11-28 (Europe/Berlin).",
        "PostHog's Organic Search channel.",
        "hostName | landingPage | sessions",
        "example.com | /a | 7",
      ].join("\n"),
    );
  });

  it("refuses a Google Analytics-only report while PostHog is active", async () => {
    const result = await tools.getGoogleAnalyticsPagePerformanceTool.handler(
      { ...page, includeDate: true, channel: "all" },
      toolContext,
    );

    expect(mocks.runReport).not.toHaveBeenCalled();
    expect(textContent(result)).toContain(
      "PostHog is this project's active analytics provider",
    );
  });

  it("refuses an option only Google Analytics has instead of ignoring it", async () => {
    const result = await tools.getAnalyticsTrafficAcquisitionTool.handler(
      { ...page, breakdown: "channel_group", comparePreviousPeriod: true },
      toolContext,
    );

    expect(result.structuredContent).toMatchObject({
      status: "error",
      error: { code: "analytics_option_unsupported" },
    });
  });

  it("points a project with no analytics at its integrations page", async () => {
    mocks.getProjectAnalytics.mockResolvedValue(null);

    const result = await tools.getAnalyticsOrganicOverviewTool.handler(
      { projectId: "project_1", trend: "daily" },
      toolContext,
    );

    expect(result.structuredContent).toMatchObject({
      status: "error",
      error: {
        code: "analytics_not_connected",
        actionUrl:
          "https://open-seo.test/p/project_1/settings/integrations#analytics",
      },
    });
  });
});
