import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GscPerformanceInput } from "@/server/features/gsc/searchAnalytics";
import { GscNotConnectedError } from "@/server/lib/gscErrors";
import { WrappedPeriodMode } from "@/shared/seo-wrapped";
import { WrappedService } from "./WrappedService";

const {
  getPerformance,
  getConnection,
  getConfigsForProject,
  getEarliest,
  getLatest,
} = vi.hoisted(() => ({
  getPerformance:
    vi.fn<(input: GscPerformanceInput) => Promise<{ rows: unknown[] }>>(),
  getConnection: vi.fn<() => Promise<{ siteUrl: string } | null>>(),
  getConfigsForProject:
    vi.fn<() => Promise<Array<{ id: string; domain: string }>>>(),
  getEarliest: vi.fn<() => Promise<unknown[]>>(),
  getLatest: vi.fn<() => Promise<unknown[]>>(),
}));
vi.mock("@/server/features/gsc/services/GscService", async () => ({
  GscService: { getPerformance, getConnection },
  GscNotConnectedError: (await import("@/server/lib/gscErrors"))
    .GscNotConnectedError,
  isExpectedGrantFailure: () => false,
}));
vi.mock(
  "@/server/features/rank-tracking/repositories/RankTrackingRepository",
  () => ({
    RankTrackingRepository: {
      getConfigsForProject,
      getKeywordsForConfig: () => Promise.resolve([{ id: "kw" }]),
      getEarliestSnapshotsSince: getEarliest,
      getLatestSnapshotsForKeywords: getLatest,
      getConfigTrend: () => Promise.resolve([]),
    },
  }),
);
// The deck straight from its sources, without the cache in front of it.
vi.mock("@/server/features/dashboard/services/DashboardCacheService", () => ({
  DashboardCacheService: {
    gscNamespace: () => "wrapped",
    readThrough: async ({ load }: { load: () => Promise<unknown> }) => ({
      value: await load(),
    }),
  },
}));
vi.mock("@/server/features/wrapped/WrappedRepository", () => ({
  WrappedRepository: { getActivity: () => Promise.resolve({}) },
}));

// Installed 100 days before "today": the period is the last 100 days of
// Search Console data and the baseline the 100 days before.
const project = {
  id: "p1",
  organizationId: "o1",
  name: "Acme",
  domain: "acme.com",
  createdAt: "2026-08-29 12:00:00",
};

// One baseline day and one period day, so the totals are exactly these.
function searchTotals(prevClicks: number, clicks: number) {
  getPerformance.mockImplementation((input) =>
    Promise.resolve({
      rows:
        input.dimensions?.[0] === "date"
          ? [
              row(input.startDate ?? "", prevClicks),
              row(input.endDate ?? "", clicks),
            ]
          : [],
    }),
  );
}
const row = (date: string, clicks: number) => ({
  keys: [date],
  clicks,
  impressions: 1000,
  ctr: 0,
  position: 10,
});
const snapshot = (
  device: "desktop" | "mobile",
  position: number | null,
  checkedAt: string,
) => ({
  trackingKeywordId: "kw",
  keyword: "acme",
  device,
  position,
  checkedAt,
});

describe("WrappedService.getPositiveDeck", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-09T12:00:00Z") });
    getConfigsForProject.mockResolvedValue([]);
    getConnection.mockResolvedValue({ siteUrl: "sc-domain:acme.com" });
    getEarliest.mockResolvedValue([]);
    getLatest.mockResolvedValue([]);
  });

  it.each([
    // +10% but only +9 clicks: too small to celebrate.
    { prevClicks: 90, clicks: 99, wins: null },
    // +10 clicks but only +5%.
    { prevClicks: 200, clicks: 210, wins: null },
    { prevClicks: 100, clicks: 110, wins: ["clicks"] },
  ])(
    "counts clicks $prevClicks → $clicks as a win: $wins",
    async ({ prevClicks, clicks, wins }) => {
      searchTotals(prevClicks, clicks);
      const deck = await WrappedService.getPositiveDeck(project);
      expect(deck?.wins ?? null).toEqual(wins);
    },
  );

  it("counts a keyword tracked on both devices once, by its desktop rank", async () => {
    getPerformance.mockRejectedValue(new GscNotConnectedError("p1"));
    getConfigsForProject.mockResolvedValue([{ id: "c1", domain: "acme.com" }]);
    // Desktop slipped while mobile climbed: no win.
    getEarliest.mockResolvedValue([
      snapshot("desktop", 4, "2026-10-01 00:00:00"),
      snapshot("mobile", 30, "2026-10-01 00:00:00"),
    ]);
    getLatest.mockResolvedValue([
      snapshot("desktop", 6, "2026-12-01 00:00:00"),
      snapshot("mobile", 2, "2026-12-01 00:00:00"),
    ]);

    expect(await WrappedService.getPositiveDeck(project)).toBeNull();
  });

  it.each([
    { domain: "www.acme.com", wins: ["top10", "climbers"] },
    // A competitor's tracker in the same project is not the project's win.
    { domain: "rival.com", wins: null },
  ])(
    "counts a keyword that climbed on a $domain tracker: $wins",
    async ({ domain, wins }) => {
      getPerformance.mockRejectedValue(new GscNotConnectedError("p1"));
      getConfigsForProject.mockResolvedValue([{ id: "c1", domain }]);
      getEarliest.mockResolvedValue([
        snapshot("desktop", 30, "2026-10-01 00:00:00"),
      ]);
      getLatest.mockResolvedValue([
        snapshot("desktop", 2, "2026-12-01 00:00:00"),
      ]);

      const deck = await WrappedService.getPositiveDeck(project);
      expect(deck?.wins ?? null).toEqual(wins);
    },
  );
});

describe("WrappedService.getDeck", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-09T12:00:00Z") });
    getConfigsForProject.mockResolvedValue([]);
    getConnection.mockResolvedValue({ siteUrl: "sc-domain:acme.com" });
  });

  it("has no deck until the project has a Search Console property", async () => {
    getConnection.mockResolvedValue(null);
    getPerformance.mockRejectedValue(new GscNotConnectedError("p1"));
    // A rank tracking win alone used to make a deck.
    getConfigsForProject.mockResolvedValue([{ id: "c1", domain: "acme.com" }]);
    getEarliest.mockResolvedValue([
      snapshot("desktop", 30, "2026-10-01 00:00:00"),
    ]);
    getLatest.mockResolvedValue([
      snapshot("desktop", 2, "2026-12-01 00:00:00"),
    ]);
    expect(await WrappedService.getDeck(project)).toBeNull();
  });

  it("picks the biggest gainer that doesn't name the project as the breakout search", async () => {
    // The period is Aug 29 – Dec 6; the queries are this period's, so both
    // are new since the baseline.
    getPerformance.mockImplementation((input) =>
      Promise.resolve({
        rows:
          input.dimensions?.[0] === "date"
            ? [row(input.endDate ?? "", 600)]
            : input.dimensions?.[0] === "query" &&
                input.startDate === "2026-08-29"
              ? [
                  { ...row("", 500), keys: ["Acme Login"] },
                  { ...row("", 50), keys: ["blue widgets"] },
                ]
              : [],
      }),
    );

    const deck = await WrappedService.getDeck(project);
    expect(deck?.search?.topQuery?.key).toBe("blue widgets");
  });

  it("gives a project made this week its Search Console history, without its few days of activity", async () => {
    searchTotals(100, 200);
    const deck = await WrappedService.getDeck({
      ...project,
      createdAt: "2026-12-05 12:00:00",
    });
    expect(deck?.period).toMatchObject({
      mode: WrappedPeriodMode.New,
      days: 240,
    });
    expect(deck?.activity).toBeNull();
  });

  it("names a project without a website by its Search Console property", async () => {
    searchTotals(100, 200);
    const deck = await WrappedService.getDeck({
      ...project,
      name: "Default",
      domain: null,
    });
    expect(deck?.project.domain).toBe("acme.com");
  });
});
