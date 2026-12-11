import { beforeEach, describe, expect, it, vi } from "vitest";
import { UmamiReportingService } from "@/server/features/umami/services/UmamiReportingService";
import { createUmamiClient } from "@/server/lib/umamiClient";
import { UMAMI_CLOUD_HOST } from "@/shared/analytics";

const mocks = vi.hoisted(() => ({
  getByProjectId: vi.fn(),
  fetch: vi.fn<(url: string) => Promise<Response>>(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock(
  "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository",
  () => ({
    AnalyticsKeyConnectionRepository: { getByProjectId: mocks.getByProjectId },
  }),
);
vi.mock("@/server/features/umami/services/UmamiService", () => ({
  UmamiService: {
    clientFor: () =>
      Promise.resolve(
        createUmamiClient({ host: UMAMI_CLOUD_HOST, auth: { apiKey: "key" } }),
      ),
  },
}));

const metricRow = (name: string, visits: number) => ({
  name,
  pageviews: String(visits * 2),
  visitors: visits,
  visits,
  bounces: 0,
  totaltime: "0",
});

/** Answers each Umami call by its path and `type`, and records the URLs. */
function answer(byType: Record<string, unknown>) {
  mocks.fetch.mockImplementation((url) => {
    const { pathname, searchParams } = new URL(url);
    const key = pathname.endsWith("/pageviews")
      ? "pageviews"
      : `${searchParams.get("type")}:${searchParams.get("hostname") ?? ""}`;
    return Promise.resolve(Response.json(byType[key] ?? []));
  });
}

const page = {
  projectId: "project_1",
  startDate: "2026-11-01",
  endDate: "2026-11-07",
};

describe("UmamiReportingService", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mocks.fetch);
    mocks.getByProjectId.mockResolvedValue({
      siteId: "2ee16eb1-a1c3-4178-a592-9caac181b32c",
      siteName: "Example",
      host: UMAMI_CLOUD_HOST,
      timeZone: "Europe/Berlin",
    });
  });

  it("reads each hostname's search-engine entry pages over the range in the project's time zone, and pages them", async () => {
    answer({
      "hostname:": [
        metricRow("example.com", 9),
        metricRow("www.example.com", 2),
      ],
      "entry:eq.example.com": [metricRow("/a", 5), metricRow("/b", 4)],
      "entry:eq.www.example.com": [metricRow("/c", 3)],
    });

    const result = await UmamiReportingService.getOrganicLandingPages({
      ...page,
      limit: 2,
      offset: 1,
    });

    const entryUrl = new URL(
      mocks.fetch.mock.calls
        .map(([url]) => url)
        .find((url) => url.includes("type=entry")) ?? "",
    );
    expect(entryUrl.origin + entryUrl.pathname).toBe(
      `${UMAMI_CLOUD_HOST}/v1/websites/2ee16eb1-a1c3-4178-a592-9caac181b32c/metrics/expanded`,
    );
    expect(Object.fromEntries(entryUrl.searchParams)).toMatchObject({
      // Midnight in Berlin, CET, through the last millisecond of 7 November.
      startAt: String(Date.parse("2026-10-31T23:00:00Z")),
      endAt: String(Date.parse("2026-11-07T23:00:00Z") - 1),
      timezone: "Europe/Berlin",
    });
    expect(entryUrl.searchParams.get("referrer")).toContain("google\\.");
    expect(entryUrl.searchParams.get("query")).toContain("nre.ad_id=");
    expect(result.rows).toEqual([
      { hostName: "example.com", landingPage: "/b", visits: 4, visitors: 4 },
      {
        hostName: "www.example.com",
        landingPage: "/c",
        visits: 3,
        visitors: 3,
      },
    ]);
    expect(result.pageInfo).toEqual({
      offset: 1,
      limit: 2,
      hasMore: false,
      nextOffset: null,
    });
  });

  it("takes the overview totals from Umami's Organic Search channel", async () => {
    answer({
      "channel:": [
        metricRow("direct", 50),
        { ...metricRow("organicSearch", 20), bounces: 5, totaltime: "1200" },
      ],
      pageviews: {
        pageviews: [{ x: "2026-11-01T00:00:00Z", y: 8 }],
        sessions: [{ x: "2026-11-01T00:00:00Z", y: 6 }],
      },
    });

    const result = await UmamiReportingService.getOrganicOverview(page);

    expect(result.current).toEqual({
      visits: 20,
      visitors: 20,
      pageviews: 40,
      bounceRate: 0.25,
      avgVisitDuration: 60,
    });
    expect(result.trend).toEqual([{ date: "2026-11-01", visitors: 6 }]);
  });

  it.each([
    [
      "a weekly trend",
      () =>
        UmamiReportingService.getOrganicOverview({ ...page, trend: "weekly" }),
    ],
    [
      "organic-only custom events",
      () =>
        UmamiReportingService.getConversions({
          ...page,
          channel: "organic_search",
        }),
    ],
    [
      "custom events by landing page",
      () =>
        UmamiReportingService.getConversions({
          ...page,
          channel: "all",
          breakdown: "event_and_landing_page",
        }),
    ],
  ])("refuses %s, which Umami can't report", async (_name, run) => {
    await expect(run()).rejects.toMatchObject({
      code: "analytics_option_unsupported",
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
