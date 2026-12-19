import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { beforeEach, expect, it, vi } from "vitest";
import { AuditRepository as repo } from "./AuditRepository";

let database: DatabaseSync;
vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/db/runBatch", () => ({}));
vi.mock("@/db", () => ({
  db: drizzle(async (query, params: SQLInputValue[]) => {
    const rows = database.prepare(query).all(...params);
    return { rows: rows.map((row) => Object.values(row)) };
  }),
}));

const settings = {
  startUrl: "https://example.com/",
  scope: "domain",
  maxPages: 50,
  excludePaths: "[]",
  renderJavaScript: false,
  lighthouseStrategy: "none",
  scheduleInterval: "weekly",
  nextRunAt: "2026-02-01T00:00:00.000Z",
} as const;
const nextRunAt = "2026-02-08T00:00:00.000Z";
const schedules = repo.schedules;

beforeEach(async () => {
  database?.close();
  database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE projects(id text PRIMARY KEY,organization_id text, archived_at text);
    INSERT INTO projects VALUES ('p','org',NULL),('archived','org','2026'),('other','other',NULL);
    CREATE TABLE audits(id text PRIMARY KEY,project_id text,status text,pages_total integer,lighthouse_total integer);
    INSERT INTO audits VALUES ('a','p','running',50,0),('b','p','running',20,20),('c','archived','failed',30,0),('d','other','running',100,0);
  `);
  database.exec(readFileSync("drizzle/sqlite/0083_rapid_namora.sql", "utf8"));
  await schedules.save({ projectId: "p", revision: 0 }, settings);
});

it("preserves parallel manual audits and counts archived history in the owning organization", async () => {
  expect(await repo.getAuditUsageForOrganization("org", "p")).toMatchObject({
    capacityUnits: 120,
    retainedUnits: 30,
    runningCount: 2,
    scheduledCount: 0,
    projectRunningCount: 2,
  });
  database.exec(
    "INSERT INTO audits VALUES ('e','p','running',50,0,'scheduled','first')",
  );
  for (const [status, slot] of [
    ["running", "second"],
    ["completed", "first"],
  ]) {
    expect(() =>
      database
        .prepare("INSERT INTO audits VALUES ('f','p',?,50,0,'scheduled',?)")
        .run(status, slot),
    ).toThrow(/unique/i);
  }
});

it("allows only one tick to claim the slot and protects edits against a late restore", async () => {
  const [{ schedule, organizationId }] = await schedules.listDue(
    settings.nextRunAt,
  );
  const claim = () =>
    schedules.updateSlot(schedule, organizationId, { nextRunAt });
  const results = await Promise.all([claim(), claim()]);
  expect(results.filter(Boolean)).toHaveLength(1);
  const claimed = await schedules.get("p");
  await schedules.save(claimed, null);
  expect(
    await schedules.updateSlot(claimed, organizationId, {
      nextRunAt: settings.nextRunAt,
    }),
  ).toBeUndefined();
  expect(await schedules.listDue(nextRunAt)).toEqual([]);
});

it("invalidates a snapshot when the anchor stays the same or the project is archived", async () => {
  const original = await schedules.get("p");
  const edited = await schedules.save(original, { ...settings, maxPages: 100 });
  expect(
    await schedules.updateSlot(original, "org", { nextRunAt }),
  ).toBeUndefined();
  expect(
    await schedules.updateSlot(edited, "other", { nextRunAt }),
  ).toBeUndefined();
  database.exec("UPDATE projects SET archived_at='2026' WHERE id='p'");
  expect(
    await schedules.updateSlot(edited, "org", { nextRunAt }),
  ).toBeUndefined();
  expect(await schedules.listDue(nextRunAt)).toEqual([]);
});
