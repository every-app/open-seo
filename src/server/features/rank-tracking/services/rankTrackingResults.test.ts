import { beforeEach, describe, expect, it, vi } from "vitest";
import { getLatestResults } from "./rankTrackingResults";

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));

const mocks = vi.hoisted(() => ({
  getConfigById: vi.fn(),
  getKeywordsForConfig: vi.fn(),
  getLatestSnapshotsForKeywords: vi.fn(),
  getSnapshotsBeforeDate: vi.fn(),
  getLatestRunForConfig: vi.fn(),
  getEarliestSnapshotsForKeywords: vi.fn(),
}));

vi.mock(
  "@/server/features/rank-tracking/repositories/RankTrackingRepository",
  () => ({ RankTrackingRepository: mocks }),
);

describe("getLatestResults", () => {
  beforeEach(() => {
    mocks.getConfigById.mockResolvedValue({ id: "config_1", isActive: true });
    mocks.getKeywordsForConfig.mockResolvedValue([]);
    mocks.getLatestSnapshotsForKeywords.mockResolvedValue([]);
    mocks.getSnapshotsBeforeDate.mockResolvedValue([]);
    mocks.getEarliestSnapshotsForKeywords.mockResolvedValue([]);
  });

  it.each([null, { isActive: false }])(
    "checks project access and activity before any public results lookup (%j)",
    async (config) => {
      mocks.getConfigById.mockResolvedValue(config);
      await expect(
        getLatestResults("config_1", "project_1", "7d", { activeOnly: true }),
      ).rejects.toThrow("Rank tracking config not found");
      expect(mocks.getKeywordsForConfig).not.toHaveBeenCalled();
      expect(mocks.getLatestSnapshotsForKeywords).not.toHaveBeenCalled();
      expect(mocks.getSnapshotsBeforeDate).not.toHaveBeenCalled();
      expect(mocks.getLatestRunForConfig).not.toHaveBeenCalled();
    },
  );

  it.each([
    [45, "2026-12-15 23:59:59", 45],
    [45, "2026-12-16 00:00:00", null],
    [45, "2026-12-16T00:00:00.000Z", null],
    [30, "2026-12-16 09:00:00", 30],
  ])(
    "compares a miss only with a visible former rank (%i at %s)",
    async (position, checkedAt, expected) => {
      const key = { trackingKeywordId: "kw", device: "desktop" };
      mocks.getKeywordsForConfig.mockResolvedValue([{ id: "kw" }]);
      mocks.getSnapshotsBeforeDate.mockResolvedValue([{ ...key, position }]);
      mocks.getLatestSnapshotsForKeywords.mockResolvedValue([
        { ...key, position: null, checkedAt },
      ]);
      const result = await getLatestResults("config_1", "project_1");
      expect(result.rows[0]?.desktop.previousPosition).toBe(expected);
    },
  );

  it("keeps snapshot freshness when a newer run fails before writing snapshots", async () => {
    mocks.getKeywordsForConfig.mockResolvedValue([
      {
        id: "kw_1",
        keyword: "open seo",
        searchVolume: 100,
        keywordDifficulty: 10,
        cpc: 1,
      },
    ]);
    mocks.getLatestSnapshotsForKeywords.mockResolvedValue([
      {
        trackingKeywordId: "kw_1",
        device: "desktop",
        runId: "run_1",
        checkedAt: "2026-08-01 10:00:00",
        position: 3,
        url: "https://example.com/",
        serpFeatures: null,
      },
    ]);
    mocks.getLatestRunForConfig.mockResolvedValue({
      id: "run_2",
      status: "failed",
      errorMessage: "Provider request timed out",
    });

    await expect(
      getLatestResults("config_1", "project_1"),
    ).resolves.toMatchObject({
      run: {
        id: "run_2",
        lastCheckedAt: "2026-08-01 10:00:00",
        status: "failed",
        errorMessage: "Provider request timed out",
      },
    });
  });

  it("hides a running run's first-pass error while its retries are still going", async () => {
    mocks.getLatestRunForConfig.mockResolvedValue({
      id: "run_3",
      status: "running",
      errorMessage: "UPSTREAM_UNAVAILABLE",
    });

    await expect(
      getLatestResults("config_1", "project_1"),
    ).resolves.toMatchObject({
      run: { id: "run_3", status: "running", errorMessage: null },
    });
  });
});
