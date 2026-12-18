import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { beforeAll, expect, it, vi } from "vitest";
import { TurnStatus, type Turn } from "@/types/schemas/agent";
import { AgentRepository } from "./AgentRepository";
import { AgentService } from "./AgentService";

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({
  get db() {
    return database;
  },
}));

const client = createClient({ url: "file::memory:" });
const database = drizzle(client);
const owner = { userId: "user", projectId: "site" };
const turn = (id: string): Turn => ({
  id,
  question: "Track my rankings",
  answer: "",
  activity: [],
  status: TurnStatus.Running,
  approval: null,
  error: null,
});

beforeAll(async () => {
  await client.executeMultiple(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE user (id text PRIMARY KEY);
    CREATE TABLE projects (id text PRIMARY KEY);
    INSERT INTO user VALUES ('user');
    INSERT INTO projects VALUES ('site'),('removed');
    ${readFileSync("drizzle/sqlite/0087_fuzzy_paladin.sql", "utf8")}
  `);
});

it("keeps agent work private to its author and project", async () => {
  await AgentRepository.start(owner, "private", 0, turn("first"));
  for (const scope of [
    { ...owner, userId: "other" },
    { ...owner, projectId: "other" },
  ]) {
    expect(await AgentService.list(scope)).toEqual([]);
    await expect(AgentService.history(scope, "private")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  }
});

it("allows only one tab to claim the next turn after an approval request", async () => {
  await AgentRepository.start(owner, "review", 0, turn("proposal"));
  const decisions = await Promise.allSettled(
    ["approve", "decline"].map((id) =>
      AgentRepository.start(owner, "review", 1, turn(id)),
    ),
  );
  expect(
    decisions.filter((result) => result.status === "fulfilled"),
  ).toHaveLength(1);
  expect(
    decisions.find((result) => result.status === "rejected")?.reason,
  ).toMatchObject({ code: "CONFLICT" });
});

it("rejects late checkpoints after a stop", async () => {
  const reply = turn("unfinished");
  await AgentRepository.start(owner, "cancel", 0, reply);
  await AgentRepository.stop(owner, "cancel", reply.id);
  expect(
    await AgentRepository.checkpoint("cancel", {
      ...reply,
      status: TurnStatus.Complete,
      activity: [{ title: "Save report", url: "/reports/saved" }],
    }),
  ).toBe(false);
  const { turns } = await AgentRepository.read(owner, "cancel");
  expect(turns[0]).toMatchObject({
    status: TurnStatus.Stopped,
    activity: [{ url: "/reports/saved" }],
  });
});

it("erases stored messages with the project", async () => {
  await AgentRepository.start(
    { ...owner, projectId: "removed" },
    "old",
    0,
    turn("private-note"),
  );
  await client.execute("DELETE FROM projects WHERE id = 'removed'");
  const messages = await client.execute(
    "SELECT id FROM agent_turns WHERE thread_id = 'old'",
  );
  expect(messages.rows).toEqual([]);
});
