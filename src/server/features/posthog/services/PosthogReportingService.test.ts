import { beforeEach, describe, expect, it, vi } from "vitest";
import { PosthogReportingService } from "@/server/features/posthog/services/PosthogReportingService";
import { AnalyticsApiError } from "@/server/lib/analyticsApiErrors";

const mocks = vi.hoisted(() => ({
  getByProjectId: vi.fn(),
  query: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock(
  "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository",
  () => ({
    AnalyticsKeyConnectionRepository: { getByProjectId: mocks.getByProjectId },
  }),
);
vi.mock("@/server/features/posthog/services/PosthogService", () => ({
  PosthogService: {
    clientFor: () => Promise.resolve({ query: mocks.query }),
  },
}));

const page = {
  projectId: "project_1",
  startDate: "2026-11-01",
  endDate: "2026-11-07",
};

describe("PosthogReportingService", () => {
  beforeEach(() => {
    mocks.getByProjectId.mockResolvedValue({
      siteId: "42",
      siteName: "Example",
      host: "https://eu.posthog.com",
      timeZone: "Europe/Berlin",
    });
  });

  it("reads organic sessions over the range in the project's time zone and pages the rows", async () => {
    mocks.query.mockImplementation((_projectId: string, hogql: string) =>
      Promise.resolve(
        hogql.startsWith("SELECT count() AS total")
          ? [{ total: 5 }]
          : ["/a", "/b", "/c"].map((landingPage) => ({
              hostName: "example.com",
              landingPage,
              sessions: 10,
            })),
      ),
    );

    const result = await PosthogReportingService.getOrganicLandingPages({
      ...page,
      limit: 2,
      offset: 1,
    });

    const hogql = String(mocks.query.mock.calls[0]?.[1]);
    expect(hogql).toContain("$channel_type = 'Organic Search'");
    expect(hogql).toContain(
      "$start_timestamp >= toDateTime('2026-11-01 00:00:00', 'Europe/Berlin') AND $start_timestamp < toDateTime('2026-11-08 00:00:00', 'Europe/Berlin')",
    );
    expect(result.rows.map((row) => row.landingPage)).toEqual(["/b", "/c"]);
    expect(result.pageInfo).toEqual({
      offset: 1,
      limit: 2,
      hasMore: true,
      nextOffset: 3,
    });
  });

  it("counts groups no further than the row cap and says the cap was reached", async () => {
    mocks.query.mockImplementation((_projectId: string, hogql: string) =>
      Promise.resolve(
        hogql.startsWith("SELECT count() AS total") ? [{ total: 10_001 }] : [],
      ),
    );

    const result = await PosthogReportingService.getOrganicLandingPages(page);

    const countQuery = String(mocks.query.mock.calls[1]?.[1]);
    expect(countQuery).toMatch(/GROUP BY hostName, landingPage LIMIT 10001\)$/);
    expect(result.totalRowCount).toBe(10_000);
    expect(result.warnings).toContain("row_cap_reached");
    // A separate count can still see rows after the data query runs out.
    expect(result.pageInfo.nextOffset).toBeNull();
  });

  it("refuses a range longer than two years without querying PostHog", async () => {
    await expect(
      PosthogReportingService.getOrganicOverview({
        ...page,
        startDate: "2023-01-01",
        endDate: "2025-12-31",
      }),
    ).rejects.toMatchObject({ code: "validation_error" });
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it.each([
    [new AnalyticsApiError(401, "no"), "analytics_key_rejected", null],
    [new AnalyticsApiError(429, "slow down", 30), "analytics_rate_limited", 30],
    [
      new AnalyticsApiError(503, "down"),
      "analytics_upstream_unavailable",
      null,
    ],
  ])("maps %s to %s", async (error, code, retryAfterSeconds) => {
    mocks.query.mockRejectedValue(error);
    await expect(
      PosthogReportingService.getOrganicOverview(page),
    ).rejects.toMatchObject({ code, retryAfterSeconds });
  });
});
