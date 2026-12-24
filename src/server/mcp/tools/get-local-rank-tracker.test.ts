import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { getLocalRankTrackerTool } from "./get-local-rank-tracker";
import { makeToolContext, textContent } from "./tool-test-support";

const mocks = vi.hoisted(() => ({
  getAccessibleProject: vi.fn(),
  listTrackers: vi.fn(),
  getTracker: vi.fn(),
  getScanPoints: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: { getAccessibleProject: mocks.getAccessibleProject },
}));
vi.mock("@/server/features/local-seo/services/LocalSeoService", () => ({
  LocalSeoService: {
    listTrackers: mocks.listTrackers,
    getTracker: mocks.getTracker,
    getScanPoints: mocks.getScanPoints,
  },
}));

const projectId = "11111111-1111-4111-8111-111111111111";

function check(id: string, status: string, createdAt: string) {
  return { id, status, createdAt };
}

function scan(id: string, checkId: string, keywordId: string) {
  return {
    id,
    checkId,
    keywordId,
    status: "completed",
    summary: { averageRank: 2, top3Percent: 75 },
  };
}

function point(
  scanId: string,
  row: number,
  col: number,
  rank: number | null,
  status = "completed",
) {
  return { scanId, row, col, latitude: 1, longitude: 2, status, rank };
}

const trackerId = "22222222-2222-4222-8222-222222222222";

const tracker = {
  id: trackerId,
  title: "Joe's Pizza",
  gridName: "Downtown",
  gridCity: "New York, NY",
  address: "1 Main St",
  latitude: 40.7,
  longitude: -74,
  gridSize: 3,
  spacingKm: 1,
  scheduleInterval: "weekly" as const,
  nextCheckAt: "2026-12-11T06:00:00.000Z",
  lastSkipReason: null,
};

function run(args: Record<string, unknown> = {}) {
  const parsed = z
    .object(getLocalRankTrackerTool.config.inputSchema)
    .parse({ projectId, ...args });
  return getLocalRankTrackerTool.handler(parsed, makeToolContext());
}

describe("get_local_rank_tracker", () => {
  beforeEach(() => {
    mocks.getAccessibleProject.mockResolvedValue({ id: projectId });
    mocks.listTrackers.mockResolvedValue([tracker]);
    mocks.getTracker.mockResolvedValue({
      tracker,
      keywords: [
        { id: "kw_pizza", keyword: "pizza near me" },
        { id: "kw_new", keyword: "pizza delivery" },
      ],
      // Newest first, as the service returns them.
      checks: [
        check("check_running", "running", "2026-12-04T10:00:00.000Z"),
        check("check_failed", "failed", "2026-12-03T10:00:00.000Z"),
        check("check_latest", "partial", "2026-12-02T10:00:00.000Z"),
        check("check_previous", "completed", "2026-11-25T10:00:00.000Z"),
      ],
      scans: [
        scan("scan_latest_pizza", "check_latest", "kw_pizza"),
        scan("scan_latest_new", "check_latest", "kw_new"),
        scan("scan_previous_pizza", "check_previous", "kw_pizza"),
      ],
    });
    mocks.getScanPoints.mockResolvedValue([
      point("scan_previous_pizza", 0, 0, 4),
      point("scan_previous_pizza", 0, 1, 5),
      point("scan_latest_pizza", 0, 0, 1),
      point("scan_latest_pizza", 0, 1, null),
      point("scan_latest_pizza", 1, 0, null, "failed"),
    ]);
  });

  it("lists the project's tracked businesses without reading checks", async () => {
    const text = textContent(await run());

    expect(text).toContain(
      `Joe's Pizza | 1 Main St | Downtown | New York, NY | 3×3 | 1 | weekly | ${trackerId}`,
    );
    expect(mocks.getTracker).not.toHaveBeenCalled();
  });

  it("returns each keyword's latest and previous finished check, skipping running and failed checks", async () => {
    const result = await run({ trackerId });
    if (!("results" in result.structuredContent))
      throw new Error("Expected one tracker's results.");
    const { results } = result.structuredContent;

    const [pizza, delivery] = results.rows;
    expect(pizza.latest).toMatchObject({
      checkId: "check_latest",
      checkedAt: "2026-12-02T10:00:00.000Z",
      points: [
        { row: 0, col: 0, rank: 1 },
        { rank: null },
        { status: "failed" },
      ],
    });
    expect(pizza.previous).toMatchObject({ checkId: "check_previous" });
    // Added after the previous check ran.
    expect(delivery.previous).toBeNull();
    expect(results.checkRunning).toBe(true);

    const text = textContent(result);
    expect(text).toContain(
      "Schedule: weekly · next check 2026-12-11 06:00 UTC",
    );
    expect(text).toContain(
      "Latest finished check: 2026-12-02 10:00 UTC (partial). A check is running now.",
    );
    expect(text).toContain("  latest: 2026-12-02 10:00 UTC (completed)");
    expect(text).toContain("    row 0: 1 —\n    row 1: ×");
    expect(text).toContain("    row 0: 4 5");
    expect(text).toContain("  previous: no finished check");
  });
});
