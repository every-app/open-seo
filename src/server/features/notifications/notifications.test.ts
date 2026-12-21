import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { beforeEach, it, expect, vi } from "vitest";
import { db } from "@/db";
import type { BatchStatement } from "@/db/runBatch";
import { GscConnectionRepository } from "@/server/features/gsc/repositories/GscConnectionRepository";
import { NotificationService as inbox } from "./NotificationService";
import { notifyAuditChanges } from "./auditNotifications";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { GscApiError, GscNotConnectedError } from "@/server/lib/gscErrors";
import {
  enqueueSearchNotifications,
  processSearchBatch,
  SearchQuota,
} from "./searchNotifications";
import { shiftSearchDate } from "@/shared/notifications";
import { expireNotifications } from "./NotificationRepository";

let sql: DatabaseSync;
vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: vi.fn(async () => true),
  usesBetterAuthServer: async () => true,
  isEveryAppServerAuthMode: async () => false,
}));
vi.mock("@/db", async () => ({
  db: drizzle(
    async (query, params: SQLInputValue[], method) => {
      const statement = sql.prepare(query);
      const rows = statement.all(...params).map((row) => Object.values(row));
      return { rows: method === "get" ? rows[0] : rows };
    },
    { schema: await import("@/db/schema") },
  ),
}));
vi.mock("@/db/runBatch", () => ({
  runBatch: async (build: (tx: typeof db) => BatchStatement[]) => {
    for (const statement of build(db)) await statement;
  },
}));
const { getPerformance } = vi.hoisted(() => ({ getPerformance: vi.fn() }));
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: { getPerformance },
  GscNotConnectedError,
  isExpectedGrantFailure: () => false,
}));

const scheduledAt = Date.parse("2026-04-04T10:00:00Z");
const owner = { userId: "alex", organizationId: "org", role: "owner" };
const member = { ...owner, userId: "pat", role: "member" };
const migrations = readdirSync("drizzle/sqlite")
  .filter((path) => path.endsWith(".sql"))
  .map((path) => readFileSync("drizzle/sqlite/" + path, "utf8"));
beforeEach(() => {
  sql?.close();
  sql = new DatabaseSync(":memory:");
  for (const migration of migrations) sql.exec(migration);
  sql.exec(`PRAGMA foreign_keys=ON;
 INSERT INTO organization(id,name,slug,created_at) VALUES ('org','Example','example',1),('other','Other','other',1);
 INSERT INTO user(id,name,email) VALUES ('alex','Alex','alex@example.com'),('pat','Pat','pat@example.com');
 INSERT INTO session(id,token,user_id,updated_at,expires_at) VALUES ('s','session','pat',${scheduledAt},${scheduledAt + 86400000});
 INSERT INTO member(id,user_id,organization_id,created_at) VALUES ('m','pat','org',1),('o','alex','org',1);
 INSERT INTO projects(id,name,organization_id) VALUES ('p','Example','org'),('q','Private','org'),('r','Other','other');
 INSERT INTO member_projects(member_id,project_id) VALUES ('m','p');
 INSERT INTO gsc_connections(id,project_id,organization_id,site_url,connected_by_user_id) VALUES ('g','p','org','sc-domain:example.com','alex');`);
  getPerformance.mockImplementation(({ endDate }: { endDate: string }) => ({
    siteUrl: "sc-domain:example.com",
    rows: Array.from({ length: 28 }, (_, i) => ({
      keys: [shiftSearchDate(endDate, -i)],
      clicks: i < 7 ? 20 : 10,
    })),
  }));
});

it("keeps receipts personal, restricts bulk and single reads, and honors revoked access", async () => {
  const createdAt = new Date().toISOString();
  const add = sql.prepare(
    "INSERT INTO notifications(id,project_id,kind,created_at) VALUES (?,?,'audit',?)",
  );
  add.run("private", "q", createdAt);
  add.run("elsewhere", "r", createdAt);
  expect(await inbox.hasUnread(member)).toBe(false);
  await inbox.markRead(member, { id: "private" });
  await processSearchBatch("2026-04-01", undefined, scheduledAt);
  const [item] = (await inbox.list(member)).items;
  expect(item).toMatchObject({
    read: false,
    kind: "win",
    percent: 100,
    endDate: "2026-04-01",
  });
  await inbox.markRead(member, {
    through: { createdAt: item.createdAt, id: item.id },
  });
  expect(await inbox.hasUnread(member)).toBe(false);
  expect(
    sql.prepare("select notification_id from notification_reads").all(),
  ).toEqual([{ notification_id: item.id }]);
  expect(await inbox.hasUnread(owner)).toBe(true);
  sql.exec("delete from member_projects");
  expect((await inbox.list(member)).items).toHaveLength(0);
});

it("marks older pages without clearing a later arrival and expires their receipts", async () => {
  const add = sql.prepare(
    "INSERT INTO notifications(id,project_id,kind,created_at,connection_id,end_date,clicks,previous_clicks) VALUES (?,'p','win',?,'g',?,140,70)",
  );
  const now = Date.now();
  for (let i = 0; i < 6; i++)
    add.run(
      String(i),
      new Date(now - 1000).toISOString(),
      shiftSearchDate("2026-04-01", -i),
    );
  const first = await inbox.list(owner);
  const second = await inbox.list(owner, first.next ?? undefined);
  expect(first.items).toHaveLength(5);
  expect(second.items).toHaveLength(1);
  expect(second.next).toBeNull();
  add.run("new", new Date(now).toISOString(), "2026-04-02");
  await inbox.markRead(owner, { through: first.items[0] });
  expect((await inbox.list(owner, first.next ?? undefined)).items[0].read).toBe(
    true,
  );
  expect((await inbox.list(owner)).items[0]).toMatchObject({
    id: "new",
    read: false,
  });
  sql.exec("UPDATE notifications SET created_at='2020-01-01' WHERE id!='new'");
  await expireNotifications();
  expect(sql.prepare("SELECT * FROM notification_reads").all()).toHaveLength(0);
});

it.each(["2026-03-08T00:00:00-08:00", "2026-11-01T00:00:00-07:00"])(
  "schedules search checks at 12:01 AM Pacific from the %s tick",
  async (midnight) => {
    const create = vi.fn<Env["SEARCH_NOTIFICATIONS_WORKFLOW"]["create"]>();
    const workflow: Env["SEARCH_NOTIFICATIONS_WORKFLOW"] = {
      get: vi.fn().mockRejectedValue(new Error("workflow instance not found")),
      create,
      createBatch: vi.fn(),
    };
    const env = { SEARCH_NOTIFICATIONS_WORKFLOW: workflow };
    const start = Date.parse(midnight);
    await enqueueSearchNotifications(env, new Date(start - 5 * 60_000));
    await enqueueSearchNotifications(env, new Date(start));
    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0][0]?.params?.scheduledAt).toBe(start + 60_000);
  },
);

it("pauses hosted checks until someone with project access has a recent session", async () => {
  const check = () => processSearchBatch("2026-04-01", undefined, scheduledAt);
  sql.exec(`UPDATE session SET updated_at=${scheduledAt - 8 * 86400000}`);
  await check();
  sql.exec(`UPDATE session SET updated_at=${scheduledAt};
    UPDATE member_projects SET project_id='q'`);
  await check();
  expect(getPerformance).not.toHaveBeenCalled();
  sql.exec("UPDATE member SET role='admin' WHERE user_id='pat'");
  await check();
  expect(getPerformance).toHaveBeenCalledOnce();
});

it("keeps checks running where the app does not track hosted sessions", async () => {
  sql.exec("DELETE FROM session");
  vi.mocked(isHostedServerAuthMode).mockResolvedValueOnce(false);
  await processSearchBatch("2026-04-01", undefined, scheduledAt);
  expect(getPerformance).toHaveBeenCalledOnce();
});

it("skips a site disconnected during a check without counting a failure", async () => {
  getPerformance.mockRejectedValueOnce(new GscNotConnectedError("p"));
  const batch = await processSearchBatch("2026-04-01", undefined, scheduledAt);
  expect(batch).toMatchObject({ checked: 1, advanced: 0, failed: 0 });
});

it.each([
  [new GscApiError(429, "Quota reached"), SearchQuota.Temporary],
  [
    new GscApiError(403, "Forbidden", '{"reason":"dailyLimitExceeded"}'),
    SearchQuota.Daily,
  ],
] as const)(
  "stops claiming sites on %s and returns the resume cursor",
  async (error, quota) => {
    for (const id of ["h", "i", "j"]) {
      sql.exec(`INSERT INTO projects(id,name,organization_id) VALUES ('${id}','Site','org');
    INSERT INTO gsc_connections(id,project_id,organization_id,site_url,connected_by_user_id) VALUES ('${id}','${id}','org','sc-domain:example.com','alex');`);
    }
    sql.exec("UPDATE member SET role='owner' WHERE user_id='pat'");
    getPerformance.mockRejectedValueOnce(error);
    const batch = await processSearchBatch(
      "2026-04-01",
      undefined,
      scheduledAt,
    );
    expect(batch).toMatchObject({
      quota,
      checked: 3,
      lastClaimed: "i",
      more: true,
    });
    const rest = await processSearchBatch("2026-04-01", "i", scheduledAt);
    expect(rest).toMatchObject({ checked: 1, lastClaimed: "j", more: false });
    expect(getPerformance).toHaveBeenLastCalledWith(
      expect.objectContaining({ projectId: "j" }),
    );
  },
);

it("checks a property once per day and removes evidence and receipts when it changes", async () => {
  await processSearchBatch("2026-04-01", undefined, scheduledAt);
  await processSearchBatch("2026-04-01", undefined, scheduledAt);
  expect(getPerformance).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      startDate: "2026-03-02",
      endDate: "2026-04-01",
      dataState: "final",
      dimensions: ["date"],
    }),
  );
  const [item] = (await inbox.list(owner)).items;
  await inbox.markRead(owner, { id: item.id });
  await GscConnectionRepository.upsert({
    projectId: "p",
    organizationId: "org",
    siteUrl: "sc-domain:other.example",
    connectedByUserId: "alex",
    gscAccountId: "account",
    connectedAccountEmail: null,
  });
  for (const table of [
    "notifications",
    "notification_reads",
    "search_notification_state",
  ])
    expect(sql.prepare("select * from " + table).all()).toEqual([]);
});

it("replays late final dates in order without treating missing clicks as zero", async () => {
  const rows = Array.from({ length: 31 }, (_, i) => ({
    keys: [shiftSearchDate("2026-04-03", -i)],
    clicks: i < 9 ? 4 : 20,
  }));
  const response = (skip: number) => ({
    siteUrl: "sc-domain:example.com",
    rows: rows.slice(skip),
  });
  getPerformance
    .mockResolvedValueOnce(response(2))
    .mockResolvedValueOnce(response(2))
    .mockResolvedValueOnce(response(0));
  await processSearchBatch("2026-04-01", undefined, scheduledAt);
  await processSearchBatch("2026-04-02", undefined, scheduledAt);
  expect(await inbox.hasUnread(owner)).toBe(false);
  await processSearchBatch("2026-04-03", undefined, scheduledAt);
  expect((await inbox.list(owner)).items).toMatchObject([
    { kind: "decline", endDate: "2026-04-02", percent: 77 },
  ]);
  expect(
    sql.prepare("SELECT end_date FROM search_notification_state").get(),
  ).toMatchObject({ end_date: "2026-04-03" });
});

function audit(id: string, day: number) {
  sql
    .prepare(
      `INSERT INTO audits(id,project_id,started_by_user_id,start_url,config,status,completed_at) VALUES (?,'p','alex','https://example.com','{"maxPages":50}','completed',?)`,
    )
    .run(id, shiftSearchDate("2026-04-01", day));
}
function page(run: string, url: string, issue?: string) {
  const id = run + url;
  sql
    .prepare(
      "INSERT INTO audit_pages(id,audit_id,url,status_code,title,is_indexable) VALUES (?,?,?,200,'Example',?)",
    )
    .run(id, run, url, issue === "noindex-page" ? 0 : 1);
  if (issue)
    sql
      .prepare(
        "INSERT INTO audit_issues(id,audit_id,page_id,page_url,issue_type) VALUES (?,?,?,?,?)",
      )
      .run(id, run, id, url, issue);
}

it("looks back at most 100 prior audits for a matching crawl scope", async () => {
  audit("baseline", 0);
  page("baseline", "docs");
  for (let i = 0; i < 100; i++) audit(`other-${i}`, 1);
  sql.exec(
    `UPDATE audits SET config='{"maxPages":100}' WHERE id LIKE 'other-%'`,
  );
  audit("current", 2);
  page("current", "docs", "missing-title");
  audit("later", 2);

  await notifyAuditChanges("p", "current");
  expect(await inbox.hasUnread(owner)).toBe(false);

  sql.exec("DELETE FROM audits WHERE id='other-0'");
  await notifyAuditChanges("p", "current");
  expect((await inbox.list(owner)).items).toMatchObject([
    { auditId: "current", issueType: "missing-title" },
  ]);
});

it("compares only common URLs and reports a new noindex cluster once", async () => {
  audit("old", 0);
  audit("new", 1);
  audit("repeat", 2);
  for (let i = 0; i < 6; i++) {
    if (i < 5) page("old", String(i));
    page("new", String(i), "noindex-page");
    page("repeat", String(i), "noindex-page");
  }
  for (const id of ["old", "new", "new", "repeat"])
    await notifyAuditChanges("p", id);
  expect((await inbox.list(owner)).items).toMatchObject([
    { issueType: "noindex-page", auditId: "new", affectedPages: 5 },
  ]);
});

it("counts a source only for newly broken targets verified healthy in the baseline", async () => {
  audit("old", 0);
  audit("new", 1);
  for (const run of ["old", "new"]) {
    page(run, "docs");
    page(run, "blog");
  }
  page("old", "first");
  page("old", "second");
  page("old", "limit", "crawl-page-limit");
  const link = sql.prepare(
    `INSERT INTO audit_issues(id,audit_id,page_id,page_url,issue_type,details_json) VALUES (?,?,?,?,'broken-internal-link',?)`,
  );
  function broken(run: string, source: string, targetUrl: string) {
    link.run(
      run + source + targetUrl,
      run,
      run + source,
      source,
      JSON.stringify({ targetUrl, targetStatus: 404 }),
    );
  }
  broken("old", "docs", "persistent");
  broken("new", "docs", "persistent");
  broken("new", "blog", "unvisited");
  await notifyAuditChanges("p", "new");
  expect(await inbox.hasUnread(owner)).toBe(false);
  broken("new", "docs", "first");
  broken("new", "docs", "second");
  await notifyAuditChanges("p", "new");
  expect((await inbox.list(owner)).items).toMatchObject([
    { issueType: "broken-internal-link", affectedPages: 1 },
  ]);
});

it("skips partial crawls and suppresses unchanged critical issues", async () => {
  audit("old", 0);
  audit("partial", 1);
  audit("new", 2);
  page("old", "a", "broken-internal-link");
  page("new", "a", "broken-internal-link");
  page("partial", "a", "crawl-time-limit");
  page("old", "b");
  page("partial", "b", "missing-title");
  page("new", "b", "missing-title");
  await notifyAuditChanges("p", "partial");
  await notifyAuditChanges("p", "new");
  expect((await inbox.list(owner)).items).toMatchObject([
    { auditId: "new", issueType: "missing-title" },
  ]);
});
