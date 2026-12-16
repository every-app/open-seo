import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/libsql";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { hasRecentEveryAppImport } from "./recentImport";

const client = await vi.hoisted(async () => {
  const { createClient } = await import("@libsql/client");
  return createClient({ url: "file::memory:" });
});
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({ db: drizzle(client) }));

beforeAll(async () => {
  await client.executeMultiple(`
    CREATE TABLE user (id TEXT PRIMARY KEY);
    INSERT INTO user VALUES ('maker');
  `);
  await client.executeMultiple(
    readFileSync("drizzle/sqlite/0073_every_app_transfers.sql", "utf8"),
  );
});

afterAll(() => client.close());

afterEach(async () => {
  vi.useRealTimers();
  await client.execute("DELETE FROM every_app_transfers");
});

it("resumes scheduling as soon as a move finishes", async () => {
  await client.execute({
    sql: "INSERT INTO every_app_transfers (secret_hash, created_by_user_id, expires_at, active_at) VALUES ('started', 'maker', ?, ?)",
    args: [
      new Date(Date.now() + 86_400_000).toISOString(),
      new Date().toISOString(),
    ],
  });
  expect(await hasRecentEveryAppImport()).toBe(true);
  await client.execute("DELETE FROM every_app_transfers");
  expect(await hasRecentEveryAppImport()).toBe(false);
});

it("preserves the one-hour scheduling pause without extending an abandoned import", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-01T12:00:00.000Z"));
  expect(await hasRecentEveryAppImport()).toBe(false);
  await client.execute(
    "INSERT INTO every_app_transfers (secret_hash, created_by_user_id, expires_at) VALUES ('unused', 'maker', '2026-01-02')",
  );
  expect(await hasRecentEveryAppImport()).toBe(false);

  await client.execute(
    "UPDATE every_app_transfers SET active_at = '2026-01-01T12:00:00.000Z'",
  );
  vi.setSystemTime(new Date("2026-01-01T12:59:59.999Z"));
  expect(await hasRecentEveryAppImport()).toBe(true);
  vi.setSystemTime(new Date("2026-01-01T13:00:00.000Z"));
  expect(await hasRecentEveryAppImport()).toBe(false);
  const { rows } = await client.execute(
    "SELECT active_at FROM every_app_transfers",
  );
  expect(rows).toEqual([{ active_at: "2026-01-01T12:00:00.000Z" }]);
});
