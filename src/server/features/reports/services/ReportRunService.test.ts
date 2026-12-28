import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { customerHasPaidPlan } from "@/server/billing/subscription";
import { StarterSkill } from "@/types/schemas/agent";
import { ReportRunService } from "./ReportRunService";

vi.mock("@/db", () => ({
  get db() {
    return database;
  },
}));
vi.mock("@/server/features/agent/access", () => ({ requireAgent: vi.fn() }));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: async () => true,
}));
vi.mock("@/server/billing/subscription", () => ({
  customerHasPaidPlan: vi.fn(),
}));
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));

const client = createClient({ url: "file::memory:" });
const database = drizzle(client);
const owner = {
  organizationId: "workspace",
  projectId: "first",
  userId: "one",
};
const other = { ...owner, projectId: "second", userId: "two" };

beforeAll(async () => {
  await client.executeMultiple(`
    CREATE TABLE organization (id text PRIMARY KEY);
    CREATE TABLE user (id text PRIMARY KEY);
    CREATE TABLE projects (id text PRIMARY KEY);
    INSERT INTO organization VALUES ('workspace');
    INSERT INTO user VALUES ('one'),('two');
    INSERT INTO projects VALUES ('first'),('second');
    ${readFileSync("drizzle/sqlite/0096_fine_thunderball.sql", "utf8")}
  `);
});

beforeEach(async () => {
  await client.execute("DELETE FROM report_runs");
  vi.mocked(customerHasPaidPlan).mockResolvedValue(false);
});

it.each([
  { paid: false, limit: 1 },
  { paid: true, limit: 5 },
])(
  "admits only $limit concurrent report runs across users and projects",
  async ({ paid, limit }) => {
    vi.mocked(customerHasPaidPlan).mockResolvedValue(paid);
    const starts = await Promise.allSettled(
      Array.from({ length: 7 }, (_, i) =>
        ReportRunService.start(
          i % 2 ? other : owner,
          StarterSkill.SeoAudit,
          crypto.randomUUID(),
        ),
      ),
    );
    expect(starts.filter((s) => s.status === "fulfilled")).toHaveLength(limit);
    for (const result of starts)
      if (result.status === "rejected")
        expect(result.reason).toMatchObject({ code: "CONFLICT" });
    expect((await ReportRunService.list(owner)).activeCount).toBe(limit);
  },
);

it("only releases the selected user's run and ignores late stops after reuse", async () => {
  await ReportRunService.start(owner, StarterSkill.SeoAudit, "old");
  await ReportRunService.stop(other, "old");
  expect(await ReportRunService.list(other)).toEqual({
    activeCount: 1,
    runs: [],
  });
  await ReportRunService.stop(owner, "old");
  await ReportRunService.start(owner, StarterSkill.KeywordResearch, "new");
  await ReportRunService.stop(owner, "old");
  expect((await ReportRunService.list(owner)).activeCount).toBe(1);
});

it("reclaims a slot after a lost worker stops checking in", async () => {
  await ReportRunService.start(owner, StarterSkill.SeoAudit, "lost");
  await client.execute(
    "UPDATE report_runs SET updated_at = '2020-01-01T00:00:00.000Z'",
  );
  await ReportRunService.start(other, StarterSkill.SeoAudit, "replacement");
  expect((await ReportRunService.list(other)).runs).toMatchObject([
    { id: "replacement" },
  ]);
});
