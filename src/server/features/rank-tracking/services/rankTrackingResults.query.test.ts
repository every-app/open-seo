import { RankTrackingService } from "./RankTrackingService";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Client } from "@libsql/client";
import { getLatestResults } from "./rankTrackingResults";
import { RankTrackingRepository } from "../repositories/RankTrackingRepository";

const runtime = vi.hoisted(() => ({
  env: { DATABASE_PROVIDER: "d1" },
  client: null as Client | null,
}));

vi.mock("cloudflare:workers", () => ({ env: runtime.env }));
vi.mock("@/db", async () => {
  const { createClient } = await import("@libsql/client");
  const { drizzle } = await import("drizzle-orm/libsql");
  runtime.client = createClient({ url: "file::memory:" });
  return { db: drizzle(runtime.client) };
});

// Both backends store timestamps as text. Real SQLite evaluates the shared
// query predicates for each stored format; schema imports remain SQLite.
beforeAll(async () => {
  await runtime.client!.executeMultiple(`
    CREATE TABLE rank_tracking_configs (
      market_version INTEGER NOT NULL DEFAULT 0,
      id TEXT PRIMARY KEY, project_id TEXT, domain TEXT, location_code INTEGER,
      language_code TEXT, devices TEXT, serp_depth INTEGER, schedule_interval TEXT,
      location_name TEXT, is_active INTEGER, last_checked_at TEXT, next_check_at TEXT,
      last_skip_reason TEXT, created_at TEXT
    );
    CREATE TABLE rank_tracking_keywords (
      id TEXT PRIMARY KEY, config_id TEXT, keyword TEXT, match_case INTEGER,
      search_volume INTEGER, keyword_difficulty INTEGER, cpc REAL,
      metrics_fetched_at TEXT, pinned_at TEXT, created_at TEXT
    );
    CREATE TABLE rank_check_runs (
      domain TEXT, location_code INTEGER, location_name TEXT, language_code TEXT,
      market_version INTEGER NOT NULL DEFAULT 0,
      id TEXT PRIMARY KEY, config_id TEXT, project_id TEXT, status TEXT,
      keywords_total INTEGER, keywords_checked INTEGER, is_subset_run INTEGER,
      error_message TEXT, started_at TEXT, completed_at TEXT
    );
    CREATE TABLE rank_snapshots (
      id INTEGER PRIMARY KEY, run_id TEXT, tracking_keyword_id TEXT, keyword TEXT,
      device TEXT, position INTEGER, url TEXT, serp_features TEXT, checked_at TEXT
    );
    INSERT INTO rank_tracking_configs (id, project_id) VALUES ('config', 'project');
    INSERT INTO rank_tracking_keywords (id, config_id, keyword)
      VALUES ('keyword', 'config', 'example query');
  `);
});

afterAll(() => {
  runtime.client!.close();
});

const snapshots = [
  { id: "old", checkedAt: "2026-09-24T11:54:41.036Z", position: 3 },
  { id: "previous", checkedAt: "2026-09-28T03:34:28.828Z", position: 1 },
  { id: "after-cutoff", checkedAt: "2026-09-28T05:00:00.000Z", position: 2 },
  { id: "latest", checkedAt: "2026-10-05T03:36:21.058Z", position: null },
];

describe.each(["d1", "postgres"])(
  "rank results with %s timestamps",
  (provider) => {
    beforeEach(async () => {
      runtime.env.DATABASE_PROVIDER = provider;
      vi.spyOn(Date, "now").mockReturnValue(
        Date.parse("2026-10-05T04:00:00.000Z"),
      );
      await runtime.client!.executeMultiple(
        "DELETE FROM rank_snapshots; DELETE FROM rank_check_runs;",
      );
      for (const snapshot of snapshots) {
        const checkedAt =
          provider === "postgres"
            ? snapshot.checkedAt
            : snapshot.checkedAt.slice(0, 19).replace("T", " ");
        await runtime.client!.execute({
          sql: `INSERT INTO rank_check_runs
          (id, config_id, project_id, status, is_subset_run, started_at)
          VALUES (?, 'config', 'project', 'completed', 0, ?)`,
          args: [snapshot.id, checkedAt],
        });
        await runtime.client!.execute({
          sql: `INSERT INTO rank_snapshots
          (run_id, tracking_keyword_id, keyword, device, position, checked_at)
          VALUES (?, 'keyword', 'example query', 'mobile', ?, ?)`,
          args: [snapshot.id, snapshot.position, checkedAt],
        });
      }
    });

    it("uses the newest snapshot before the selected period cutoff", async () => {
      const result = await getLatestResults("config", "project", "7d");

      expect(result.rows[0].mobile).toMatchObject({
        position: null,
        previousPosition: 1,
      });
    });

    it("drops same-day history snapshots taken before the cutoff", async () => {
      const history = await RankTrackingRepository.getKeywordHistory(
        "config",
        "keyword",
        7,
      );

      expect(history.map((row) => row.position)).toEqual([2, null]);
    });
  },
);

describe("position matrix", () => {
  it("marks a keyword tracked at a run's start with no snapshot as not checked", async () => {
    await runtime.client!.executeMultiple(`
      DELETE FROM rank_snapshots; DELETE FROM rank_check_runs;
      INSERT INTO rank_tracking_keywords (id, config_id, keyword, created_at) VALUES
        ('ranked', 'config', 'ranked', '2026-07-01 00:00:00'),
        ('failed', 'config', 'failed', '2026-07-01 00:00:00'),
        ('added-later', 'config', 'added later', '2026-07-20 00:00:00');
      INSERT INTO rank_check_runs (id, config_id, project_id, status, is_subset_run, started_at)
        VALUES ('run', 'config', 'project', 'completed', 0, '2026-07-10 00:00:00');
      INSERT INTO rank_snapshots (run_id, tracking_keyword_id, keyword, device, position) VALUES
        ('run', 'ranked', 'ranked', 'desktop', 3),
        ('run', 'failed', 'failed', 'mobile', 5);
    `);

    const cells = await RankTrackingRepository.getPositionMatrix(
      "config",
      "desktop",
      10,
    );

    expect(cells).toEqual([
      expect.objectContaining({ trackingKeywordId: "ranked", checked: true }),
      expect.objectContaining({ trackingKeywordId: "failed", checked: false }),
    ]);
  });
});

it("keeps the old country's positions out of the new market", async () => {
  runtime.env.DATABASE_PROVIDER = "d1";
  const clock = vi
    .spyOn(Date, "now")
    .mockReturnValue(Date.parse("2026-10-31T12:00:00Z"));
  try {
    const client = runtime.client!;
    await client.executeMultiple(`
      INSERT INTO rank_tracking_configs (id, project_id, domain, location_code, language_code, devices, serp_depth, schedule_interval)
      VALUES ('market-test', 'project', 'example.com', 2826, 'en', 'mobile', 50, 'manual');
      INSERT INTO rank_tracking_keywords (id, config_id, keyword)
      VALUES ('payroll', 'market-test', 'payroll software');
      INSERT INTO rank_check_runs (id, config_id, project_id, status, started_at)
      VALUES ('uk', 'market-test', 'project', 'running', '2026-10-02 12:00:00');
      INSERT INTO rank_snapshots (run_id, tracking_keyword_id, keyword, device, position, checked_at)
      VALUES ('uk', 'payroll', 'payroll software', 'mobile', 4, '2026-10-02 12:03:00');
    `);
    await RankTrackingService.updateConfig("market-test", "project", {
      locationCode: 2840,
    });
    const before = await getLatestResults("market-test", "project");
    expect(before.run).toMatchObject({ id: "uk", status: "running" });
    await client.execute(
      "UPDATE rank_check_runs SET status = 'completed' WHERE id = 'uk'",
    );
    await client.executeMultiple(`
      INSERT INTO rank_check_runs (id, config_id, project_id, status, started_at, market_version)
      SELECT 'us', id, project_id, 'completed', '2026-10-30 12:00:00', market_version
      FROM rank_tracking_configs WHERE id = 'market-test';
      INSERT INTO rank_snapshots (run_id, tracking_keyword_id, keyword, device, position, checked_at)
      VALUES ('us', 'payroll', 'payroll software', 'mobile', 35, '2026-10-30 12:03:00');
    `);
    const after = await getLatestResults("market-test", "project");
    expect(after.rows[0].mobile.position).toBe(35);
    expect([
      before.rows[0].mobile.position,
      after.rows[0].mobile.previousPosition,
    ]).toEqual([null, null]);
  } finally {
    clock.mockRestore();
  }
});

it("rejects an old market when claiming or starting a due check", async () => {
  runtime.env.DATABASE_PROVIDER = "d1";
  const dueAt = "2026-10-31T00:00:00.000Z";
  await runtime.client!.execute({
    sql: `INSERT INTO rank_tracking_configs
      (id, project_id, domain, location_code, language_code, devices, serp_depth, schedule_interval, is_active, next_check_at)
      VALUES ('due', 'project', 'example.com', 2826, 'en', 'mobile', 50, 'daily', 1, ?)`,
    args: [dueAt],
  });
  await RankTrackingService.updateConfig("due", "project", {
    locationCode: 2840,
  });
  const claimed = await RankTrackingRepository.claimDueConfig({
    configId: "due",
    projectId: "project",
    observedNextCheckAt: dueAt,
    observedMarketVersion: 0,
    nextCheckAt: "2026-11-01T00:00:00.000Z",
  });
  const started = await RankTrackingRepository.tryCreateRun({
    id: "stale",
    configId: "due",
    projectId: "project",
    marketVersion: 0,
    keywordsTotal: 1,
  });
  expect({ claimed, started }).toEqual({ claimed: false, started: false });
  expect(
    await RankTrackingRepository.getConfigById({
      configId: "due",
      projectId: "project",
    }),
  ).toMatchObject({ nextCheckAt: dueAt });
});

it("restores rankings from known checks when a tracker returns to that market", async () => {
  await runtime.client!.execute(`
    INSERT INTO rank_tracking_configs (id, project_id, domain, location_code, language_code, devices, serp_depth, schedule_interval)
    VALUES ('restore-market', 'project', 'example.com', 2826, 'en', 'mobile', 50, 'manual')
  `);
  await RankTrackingRepository.tryCreateRun({
    id: "original-market",
    configId: "restore-market",
    projectId: "project",
    marketVersion: 0,
    keywordsTotal: 1,
  });
  await RankTrackingRepository.updateRun("original-market", {
    status: "completed",
  });
  await RankTrackingService.updateConfig("restore-market", "project", {
    locationCode: 2840,
  });
  expect(
    await RankTrackingRepository.getLatestRunForConfig("restore-market"),
  ).toBeNull();
  await RankTrackingService.updateConfig("restore-market", "project", {
    locationCode: 2826,
  });

  expect(
    await RankTrackingRepository.getLatestRunForConfig("restore-market"),
  ).toMatchObject({ id: "original-market", status: "completed" });
});
