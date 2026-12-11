import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { PlausibleReportingService } from "@/server/features/plausible/services/PlausibleReportingService";
import { createPlausibleClient } from "@/server/lib/plausibleClient";
import { PLAUSIBLE_CLOUD_HOST } from "@/shared/analytics";

const mocks = vi.hoisted(() => ({
  getByProjectId: vi.fn(),
  fetch: vi.fn<(url: string, init: RequestInit) => Promise<Response>>(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock(
  "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository",
  () => ({
    AnalyticsKeyConnectionRepository: { getByProjectId: mocks.getByProjectId },
  }),
);
vi.mock("@/server/features/plausible/services/PlausibleService", () => ({
  PlausibleService: {
    clientFor: () =>
      Promise.resolve(
        createPlausibleClient({
          host: PLAUSIBLE_CLOUD_HOST,
          auth: { apiKey: "key" },
        }),
      ),
  },
}));

const bodySchema = z.looseObject({
  dimensions: z.array(z.string()),
  filters: z.array(z.unknown()),
});
const parseBody = (init: RequestInit) =>
  bodySchema.parse(JSON.parse(z.string().parse(init.body)));
const bodies = () => mocks.fetch.mock.calls.map(([, init]) => parseBody(init));

const page = {
  projectId: "project_1",
  startDate: "2026-11-01",
  endDate: "2026-11-07",
};

describe("PlausibleReportingService", () => {
  beforeEach(() => {
    mocks.fetch.mockResolvedValue(
      Response.json({ results: [], meta: { total_rows: 0 } }),
    );
    vi.stubGlobal("fetch", mocks.fetch);
    mocks.getByProjectId.mockResolvedValue({
      siteId: "example.com",
      siteName: "example.com",
      host: PLAUSIBLE_CLOUD_HOST,
      timeZone: "Europe/Berlin",
    });
  });

  it("reads each hostname's organic entry pages, merges and pages them, with rates as ratios", async () => {
    mocks.fetch.mockImplementation((_url, init) => {
      const body = parseBody(init);
      if (body.dimensions[0] === "event:hostname")
        return Promise.resolve(
          Response.json({
            results: [
              { metrics: [9], dimensions: ["example.com"] },
              { metrics: [2], dimensions: ["blog.example.com"] },
            ],
          }),
        );
      const host = JSON.stringify(body.filters[1]);
      return Promise.resolve(
        Response.json({
          results: host.includes("blog.")
            ? [{ metrics: [3, 3, 50, 10], dimensions: ["/c"] }]
            : [
                { metrics: [5, 5, 40, 20], dimensions: ["/a"] },
                { metrics: [4, 4, 25, 30], dimensions: ["/b"] },
              ],
          meta: { total_rows: host.includes("blog.") ? 1 : 2 },
        }),
      );
    });

    const result = await PlausibleReportingService.getOrganicLandingPages({
      ...page,
      limit: 2,
      offset: 1,
    });

    expect(mocks.fetch.mock.calls[0]?.[0]).toBe(
      `${PLAUSIBLE_CLOUD_HOST}/api/v2/query`,
    );
    expect(bodies()[1]).toMatchObject({
      site_id: "example.com",
      date_range: ["2026-11-01", "2026-11-07"],
      filters: [
        ["is", "visit:channel", ["Organic Search"]],
        ["is", "event:hostname", ["example.com"]],
      ],
      // Every row up to the page's end, from each hostname.
      pagination: { limit: 3, offset: 0 },
    });
    expect(result.rows).toEqual([
      {
        hostName: "example.com",
        landingPage: "/b",
        visitors: 4,
        visits: 4,
        bounceRate: 0.25,
        visitDuration: 30,
      },
      {
        hostName: "blog.example.com",
        landingPage: "/c",
        visitors: 3,
        visits: 3,
        bounceRate: 0.5,
        visitDuration: 10,
      },
    ]);
    expect(result.totalRowCount).toBe(3);
  });

  it("filters goals to organic search by default", async () => {
    await PlausibleReportingService.getConversions(page);

    expect(bodies()[0]).toMatchObject({
      dimensions: ["event:goal"],
      filters: [["is", "visit:channel", ["Organic Search"]]],
    });
  });

  it("refuses goals by landing page, which Plausible can't report", async () => {
    await expect(
      PlausibleReportingService.getConversions({
        ...page,
        breakdown: "event_and_landing_page",
      }),
    ).rejects.toMatchObject({ code: "analytics_option_unsupported" });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
