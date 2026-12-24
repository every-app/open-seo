import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { RybbitReportingService } from "@/server/features/rybbit/services/RybbitReportingService";
import { createRybbitClient } from "@/server/lib/rybbitClient";
import { RYBBIT_CLOUD_HOST } from "@/shared/analytics";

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
vi.mock("@/server/features/rybbit/services/RybbitService", () => ({
  RybbitService: {
    clientFor: () =>
      Promise.resolve(
        createRybbitClient({ host: RYBBIT_CLOUD_HOST, apiKey: "key" }),
      ),
  },
}));

const filtersSchema = z.array(
  z.object({
    parameter: z.string(),
    type: z.literal("equals"),
    value: z.array(z.string()),
  }),
);

/** A request's filters as `parameter=value`; each must be an exact match. */
function filtersOf(url: URL): string[] {
  return filtersSchema
    .parse(JSON.parse(url.searchParams.get("filters") ?? "[]"))
    .map(({ parameter, value }) => `${parameter}=${value.join()}`);
}

/** Answers each Rybbit call, and records its URL. */
function answer(respond: (url: URL, filters: string[]) => unknown) {
  mocks.fetch.mockImplementation((input) => {
    const url = new URL(input);
    return Promise.resolve(Response.json(respond(url, filtersOf(url))));
  });
}

const metric = (
  rows: [string | number, number][],
  totalCount = rows.length,
) => ({
  data: {
    data: rows.map(([value, count]) => ({
      value,
      count,
      pageviews: count * 2,
      bounce_rate: 25,
      time_on_page_seconds: 12,
    })),
    totalCount,
  },
});
const goals = (conversions: number, totalPages = 1) => ({
  data: [
    {
      name: null,
      goalType: "event",
      config: { eventName: "signup" },
      total_conversions: conversions,
      total_sessions: 40,
    },
  ],
  meta: { totalPages },
});

const page = {
  projectId: "project_1",
  startDate: "2026-11-01",
  endDate: "2026-11-07",
};

describe("RybbitReportingService", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mocks.fetch);
    mocks.getByProjectId.mockResolvedValue({
      siteId: "81",
      siteName: "Example",
      host: RYBBIT_CLOUD_HOST,
      timeZone: "Europe/Berlin",
    });
  });

  it("merges each hostname's organic entry pages and pages them", async () => {
    answer((url, filters) => {
      if (url.searchParams.get("parameter") === "hostname")
        return metric([
          ["example.com", 9],
          ["www.example.com", 3],
        ]);
      return filters.includes("hostname=example.com")
        ? metric([
            ["/a", 5],
            ["/b", 3],
          ])
        : metric([["/c", 4]]);
    });

    const result = await RybbitReportingService.getOrganicLandingPages({
      ...page,
      limit: 1,
      offset: 1,
    });

    const urls = mocks.fetch.mock.calls.map(([url]) => new URL(url));
    expect(urls[0]?.pathname).toBe("/api/sites/81/metric");
    expect(Object.fromEntries(urls[0]?.searchParams ?? [])).toMatchObject({
      start_date: "2026-11-01",
      end_date: "2026-11-07",
      time_zone: "Europe/Berlin",
    });
    for (const url of urls)
      expect(filtersOf(url)).toContain("channel=Organic Search");
    expect(result.rows).toEqual([
      {
        hostName: "www.example.com",
        landingPage: "/c",
        sessions: 4,
        bounceRate: 0.25,
        avgTimeOnPage: 12,
      },
    ]);
    expect(result.totalRowCount).toBe(3);
    expect(result.pageInfo.nextOffset).toBe(2);
  });

  it("compares organic totals with the period before and reads a weekly trend", async () => {
    const totals = {
      sessions: 20,
      users: 15,
      pageviews: 40,
      pages_per_session: 2,
      bounce_rate: 25,
      session_duration: 60,
    };
    const empty = {
      sessions: 0,
      users: 0,
      pageviews: 0,
      pages_per_session: 0,
      bounce_rate: 0,
      session_duration: 0,
    };
    answer((url) => {
      if (url.pathname.endsWith("/time-series"))
        return {
          data: [
            { time: "2026-11-01 00:00:00", ...totals },
            { time: "2026-11-08 00:00:00", ...empty },
          ],
        };
      return {
        data:
          url.searchParams.get("start_date") === "2026-11-01" ? totals : empty,
      };
    });

    const result = await RybbitReportingService.getOrganicOverview({
      ...page,
      trend: "weekly",
    });

    expect(result.current).toEqual({
      sessions: 20,
      users: 15,
      pageviews: 40,
      pagesPerSession: 2,
      bounceRate: 0.25,
      avgSessionDuration: 60,
    });
    // Rybbit's series fills an empty period with zero averages.
    expect(result.previous).toEqual({
      sessions: 0,
      users: 0,
      pageviews: 0,
      pagesPerSession: null,
      bounceRate: null,
      avgSessionDuration: null,
    });
    expect(result.trend).toEqual([
      { weekStart: "2026-11-01", ...result.current },
      { weekStart: "2026-11-08", ...result.previous },
    ]);
    const series = mocks.fetch.mock.calls.find(([url]) =>
      url.includes("time-series"),
    );
    expect(new URL(series?.[0] ?? "").searchParams.get("bucket")).toBe("week");
  });

  it("lists campaigns from every channel, keeping numeric names as text", async () => {
    answer(() => metric([[2026, 4]]));

    const result = await RybbitReportingService.getTrafficAcquisition({
      ...page,
      breakdown: "campaign",
    });

    expect(filtersOf(new URL(mocks.fetch.mock.calls[0]?.[0] ?? ""))).toEqual(
      [],
    );
    expect(result.rows).toEqual([
      { utmCampaign: "2026", sessions: 4, pageviews: 8, bounceRate: 0.25 },
    ]);
  });

  it("reads every page of goals", async () => {
    answer((url) => goals(url.searchParams.get("page") === "2" ? 8 : 2, 2));

    const result = await RybbitReportingService.getConversions(page);

    expect(result.rows).toEqual([
      {
        goal: "signup",
        goalType: "event",
        conversions: 8,
        sessions: 40,
        conversionRate: 0.2,
      },
      expect.objectContaining({ conversions: 2 }),
    ]);
  });

  it("splits goals by landing page, leaving out pages that completed none", async () => {
    answer((url, filters) => {
      if (url.pathname.endsWith("/goals"))
        return goals(filters.includes("entry_page=/b") ? 0 : 4);
      return url.searchParams.get("parameter") === "hostname"
        ? metric([["example.com", 9]])
        : metric(
            [
              ["/a", 5],
              ["/b", 4],
            ],
            30,
          );
    });

    const result = await RybbitReportingService.getConversions({
      ...page,
      channel: "all",
      breakdown: "event_and_landing_page",
    });

    expect(result.rows).toEqual([
      {
        hostName: "example.com",
        landingPage: "/a",
        goal: "signup",
        goalType: "event",
        conversions: 4,
        sessions: 40,
        conversionRate: 0.1,
      },
    ]);
    expect(result.warnings).toContain("landing_pages_truncated");
  });

  it("keeps goals by landing page inside Rybbit Cloud's burst limit", async () => {
    const [goal] = goals(4).data;
    answer((url) => {
      if (url.pathname.endsWith("/goals"))
        return {
          data: Array.from({ length: 100 }, () => goal),
          meta: { totalPages: 3 },
        };
      return url.searchParams.get("parameter") === "hostname"
        ? metric(Array.from({ length: 10 }, (_, i) => [`h${i}.com`, 9]))
        : metric(Array.from({ length: 20 }, (_, i) => [`/${i}`, 5]));
    });

    await RybbitReportingService.getConversions({
      ...page,
      breakdown: "event_and_landing_page",
    });

    expect(mocks.fetch.mock.calls.length).toBeLessThanOrEqual(50);
  });

  it("says how to get conversions when the site has no goals", async () => {
    answer(() => ({ data: [], meta: { totalPages: 0 } }));

    const result = await RybbitReportingService.getConversions(page);

    expect(result.rows).toEqual([]);
    expect(result.definition).toContain("This site has no goals.");
  });

  it("doesn't read landing pages when no goal was completed", async () => {
    answer(() => goals(0));

    const result = await RybbitReportingService.getConversions({
      ...page,
      breakdown: "event_and_landing_page",
    });

    expect(result).toMatchObject({ rows: [], warnings: [] });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    [403, {}, "analytics_key_rejected", null],
    [429, { "retry-after": "34" }, "analytics_rate_limited", 34],
  ])(
    "reports a %i from Rybbit as its own error",
    async (status, headers, code, retryAfterSeconds) => {
      mocks.fetch.mockResolvedValue(new Response("{}", { status, headers }));

      await expect(
        RybbitReportingService.getConversions(page),
      ).rejects.toMatchObject({ code, retryAfterSeconds });
    },
  );
});
