import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { beforeAll, expect, it, vi } from "vitest";
import { AgentRating, TurnStatus, type Turn } from "@/types/schemas/agent";
import { captureServerEvent } from "@/server/lib/posthog";
import { AgentRepository } from "./AgentRepository";
import { AgentService } from "./AgentService";
import { conversationContext, rememberPages } from "./conversationContext";

vi.mock("cloudflare:workers", () => ({
  env: { DATABASE_PROVIDER: "d1" },
  waitUntil: vi.fn(),
}));
vi.mock("@/server/lib/posthog", () => ({ captureServerEvent: vi.fn() }));
vi.mock("@/db", () => ({
  get db() {
    return database;
  },
}));

const client = createClient({ url: "file::memory:" });
const database = drizzle(client);
const owner = { userId: "user", projectId: "site", organizationId: "org" };
const turn = (id: string): Turn => ({
  id,
  question: "Track my rankings",
  answer: "",
  activity: [],
  status: TurnStatus.Running,
  position: 0,
  startedAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  error: null,
  rating: null,
});

beforeAll(async () => {
  await client.executeMultiple(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE user (id text PRIMARY KEY);
    CREATE TABLE projects (id text PRIMARY KEY);
    INSERT INTO user VALUES ('user');
    INSERT INTO projects VALUES ('site'),('removed'),('race'),('cancel'),('search'),('lost'),('feedback'),('reads');
    ${readFileSync("drizzle/sqlite/0087_fuzzy_paladin.sql", "utf8")}
    ${readFileSync("drizzle/sqlite/0088_new_lady_deathstrike.sql", "utf8")}
    ${readFileSync("drizzle/sqlite/0089_gifted_nextwave.sql", "utf8")}
    ${readFileSync("drizzle/sqlite/0091_natural_kate_bishop.sql", "utf8")}
  `);
});

it("recalls a verified public page on follow-up without retaining the response body or private links", async () => {
  const scope = { ...owner, projectId: "reads" };
  const reply = turn(crypto.randomUUID());
  const threadId = await AgentRepository.start(scope, undefined, reply);
  const url = "https://example.com/service";
  const item = { title: "Read a public web page" };
  const tags = {
    title: "Service in Madison",
    metaDescription: null,
    robots: null,
    ogTitle: "Service",
    ogDescription: null,
  };
  rememberPages(
    "scrape_page",
    {
      finalUrl: url,
      content: "Full text",
      seo: { ...tags, canonical: url + "?token=private" },
    },
    item,
  );
  await AgentRepository.checkpoint(threadId, {
    ...reply,
    status: TurnStatus.Complete,
    activity: [item],
  });
  const { turns } = await AgentService.history(scope);
  expect(turns[0]?.activity).toEqual([
    { title: item.title, pageRead: { url, includedPageText: true, tags } },
  ]);
  const followUp = conversationContext(turn("next"), turns);
  expect(followUp.recentPublicPageReads).toMatchObject([
    { url, tags, readAt: reply.updatedAt },
  ]);
});

it("distinguishes a successful text-only read from missing tags", () => {
  const url = "https://example.com/care";
  const prior = turn("read");
  const item = { title: "Read a public web page" };
  rememberPages(
    "scrape_page",
    { finalUrl: url, content: "Care guide", seo: null },
    item,
  );
  prior.activity.push(item);
  const [read] = conversationContext(turn("next"), [
    prior,
  ]).recentPublicPageReads;
  expect(read).toMatchObject({ url, tags: null });
  expect(read?.coverage).toContain("returned page text");
});

it("keeps agent work private to its author and project", async () => {
  await AgentRepository.start(owner, undefined, turn("first"));
  for (const scope of [
    { ...owner, userId: "other" },
    { ...owner, projectId: "other" },
  ]) {
    expect((await AgentService.history(scope)).turns).toEqual([]);
    expect(
      (await AgentService.history(scope, { query: "rankings" })).turns,
    ).toEqual([]);
  }
});

it("claims the first message once even when two tabs start simultaneously", async () => {
  const decisions = await Promise.allSettled(
    ["left", "right"].map((id) =>
      AgentRepository.start(
        { ...owner, projectId: "race" },
        undefined,
        turn(id),
      ),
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
  const scope = { userId: "user", projectId: "cancel" };
  const threadId = await AgentRepository.start(scope, undefined, reply);
  await AgentRepository.stop(scope, reply.id);
  expect(
    await AgentRepository.checkpoint(threadId, {
      ...reply,
      status: TurnStatus.Complete,
      activity: [{ title: "Save report", url: "/reports/saved" }],
    }),
  ).toBe(false);
  const { turns } = await AgentRepository.read(scope);
  expect(turns[0]).toMatchObject({
    status: TurnStatus.Stopped,
    activity: [{ url: "/reports/saved" }],
  });
});

it("recovers a lost Worker once and preserves the partial answer on reconnect", async () => {
  const scope = { ...owner, projectId: "lost" };
  const reply = turn(crypto.randomUUID());
  const threadId = await AgentRepository.start(scope, undefined, reply);
  await AgentRepository.checkpoint(threadId, {
    ...reply,
    answer: "Partial reply",
    updatedAt: new Date(Date.now() - 60000).toISOString(),
  });
  const [recovered] = await AgentService.updates(scope, [reply.id]);
  expect(recovered).toMatchObject({
    status: TurnStatus.Interrupted,
    answer: "Partial reply",
  });
  expect((await AgentService.history(scope)).turns).toEqual([recovered]);
  expect(captureServerEvent).toHaveBeenCalledExactlyOnceWith({
    distinctId: scope.userId,
    organizationId: scope.organizationId,
    event: "agent:turn",
    properties: {
      project_id: scope.projectId,
      turn_id: reply.id,
      status: TurnStatus.Interrupted,
      recovered: true,
    },
  });
});

it("only lets the owner rate a completed reply and doesn't reorder it", async () => {
  const scope = { ...owner, projectId: "feedback" };
  const reply = turn(crypto.randomUUID());
  const threadId = await AgentRepository.start(scope, undefined, reply);
  await expect(
    AgentService.rate(scope, reply.id, AgentRating.Up),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  await AgentRepository.checkpoint(threadId, {
    ...reply,
    answer: "Done",
    status: TurnStatus.Complete,
  });
  await AgentService.rate(scope, reply.id, AgentRating.Up);
  for (const other of [owner, { ...scope, userId: "other" }]) {
    await expect(
      AgentService.rate(other, reply.id, AgentRating.Down),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  }
  expect((await AgentService.history(scope)).turns[0]).toMatchObject({
    rating: AgentRating.Up,
    updatedAt: reply.updatedAt,
  });
});

it("erases stored messages with the project", async () => {
  await AgentRepository.start(
    { ...owner, projectId: "removed" },
    undefined,
    turn("private-note"),
  );
  await client.execute("DELETE FROM projects WHERE id = 'removed'");
  const messages = await client.execute(
    "SELECT id FROM agent_turns WHERE id = 'private-note'",
  );
  expect(messages.rows).toEqual([]);
});

it("opens a literal reply match beyond the latest page without skipping tied timestamps", async () => {
  const scope = { ...owner, projectId: "search" };
  const first = turn(crypto.randomUUID());
  const threadId = await AgentRepository.start(scope, undefined, first);
  await AgentRepository.checkpoint(threadId, {
    ...first,
    status: TurnStatus.Complete,
    answer: "Ключевые слова [Growth of 20%_!*?]",
  });
  for (let position = 1; position <= 61; position++)
    await AgentRepository.start(
      scope,
      { threadId },
      {
        ...first,
        id: crypto.randomUUID(),
        position,
        question: "Ключевые слова [Growth of 2000!!]",
      },
    );
  const recent = await AgentService.history(scope);
  expect(recent.older?.position).toBe(42);
  const query = "ключевые слова [growth OF 20%_!*?]";
  const search = await AgentService.history(scope, { query });
  expect(search.turns).toEqual([]);
  expect(search.older?.position).toBe(2);
  const { turns } = await AgentService.history(scope, {
    query,
    page: { before: search.older! },
  });
  expect(turns.map((t) => t.id)).toEqual([first.id]);
  const original = await AgentService.history(scope, {
    page: { from: turns[0] },
  });
  expect(original.turns[0].id).toBe(first.id);
  expect(original.older).toBeNull();
  const older = await AgentService.history(scope, {
    page: { before: recent.older! },
  });
  expect(older.turns[0].position).toBe(22);
  expect(older.turns.at(-1)?.position).toBe(41);
});
