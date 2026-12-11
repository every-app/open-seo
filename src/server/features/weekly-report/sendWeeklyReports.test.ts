import { sort } from "remeda";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { sendWeeklyReportEvent as SendWeeklyReportEvent } from "@/server/email/loops";
import type {
  GscSearchAnalyticsRequest,
  GscSearchAnalyticsRow,
} from "@/server/lib/gscClient";
import type * as RuntimeEnv from "@/server/lib/runtime-env";
import { GscTokenError } from "@/server/lib/gscErrors";
import {
  enqueueWeeklyReportWorkflow,
  processWeeklyReportBatch,
} from "./sendWeeklyReports";
import { getWeeklyReportWeek } from "./weeklyReportWindow";

const { testDb, sendWeeklyReportEvent, querySearchAnalytics } =
  await vi.hoisted(async () => {
    const { createAiVisibilityTestDb } =
      await import("@/server/features/ai-visibility/aiVisibilityTestDb");
    return {
      testDb: await createAiVisibilityTestDb(),
      sendWeeklyReportEvent: vi.fn<typeof SendWeeklyReportEvent>(),
      querySearchAnalytics:
        vi.fn<
          (
            userId: string,
            siteUrl: string,
            request: GscSearchAnalyticsRequest,
          ) => Promise<GscSearchAnalyticsRow[]>
        >(),
    };
  });

vi.mock("cloudflare:workers", () => ({
  env: { DATABASE_PROVIDER: "d1", BETTER_AUTH_SECRET: "test-secret" },
}));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));
vi.mock("@/server/lib/runtime-env", async (importOriginal) => ({
  ...(await importOriginal<typeof RuntimeEnv>()),
  isHostedServerAuthMode: async () => true,
  usesBetterAuthServer: async () => true,
  getOptionalEnvValue: async (name: string) =>
    name === "BETTER_AUTH_URL" ? "https://app.example" : undefined,
}));
vi.mock("@/server/email/loops", () => ({
  getWeeklyReportEventConfig: () => ({
    apiKey: "key",
    eventName: "weekly_report_ready",
  }),
  sendWeeklyReportEvent,
}));
vi.mock("@/server/lib/gscClient", () => ({
  createGscClient: ({ userId }: { userId: string }) => ({
    querySearchAnalytics: (
      siteUrl: string,
      request: GscSearchAnalyticsRequest,
    ) => querySearchAnalytics(userId, siteUrl, request),
  }),
}));

function row(key: string, clicks: number, position = 8) {
  return {
    keys: [key],
    clicks,
    impressions: clicks * 20,
    ctr: 0.05,
    position,
  };
}

const MONDAY_NOW = new Date("2026-12-07T15:05:00Z");
const TEST_WEEK = getWeeklyReportWeek(MONDAY_NOW)!;
const ACTIVE_SINCE_ISO = new Date(
  MONDAY_NOW.getTime() - 30 * 24 * 60 * 60_000,
).toISOString();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(MONDAY_NOW);
  sendWeeklyReportEvent.mockResolvedValue({
    duplicate: false,
    rateLimitRemaining: 9,
  });
  querySearchAnalytics.mockImplementation(
    async (
      userId: string,
      siteUrl: string,
      request: GscSearchAnalyticsRequest,
    ) => {
      if (userId === "revoked") throw new GscTokenError("refresh revoked");
      if (siteUrl.includes("quiet.example")) return [];
      switch (request.dimensions?.[0]) {
        case "date":
          return [row("2026-11-24", 35, 8), row("2026-12-01", 45, 7.2)];
        case "query": {
          const current = request.startDate === "2026-11-28";
          return [
            row("seo tools", current ? 40 : 20),
            row("rank tracker", current ? 5 : 15),
          ];
        }
        default: {
          const current = request.startDate === "2026-11-28";
          return [row("https://beta.example/blog", current ? 40 : 20)];
        }
      }
    },
  );

  await testDb.client.executeMultiple(`
    DELETE FROM weekly_report_sends;
    DELETE FROM member_projects;
    DELETE FROM member;
    DELETE FROM gsc_connections;
    DELETE FROM projects;
    DELETE FROM session;
    DELETE FROM user;
    DELETE FROM organization;
    INSERT INTO organization (id, name, slug, created_at)
      VALUES ('org-a', 'A', 'a', 0), ('org-b', 'B', 'b', 0);
    INSERT INTO projects (id, organization_id, name, domain) VALUES
      ('acme', 'org-a', 'Acme', 'acme.example'),
      ('beta', 'org-a', 'Beta', 'beta.example'),
      ('gamma', 'org-a', 'Gamma', 'gamma.example'),
      ('quiet', 'org-a', 'Quiet', 'quiet.example'),
      ('other', 'org-b', 'Other', 'other.example');
    INSERT INTO gsc_connections (id, project_id, organization_id, site_url, connected_by_user_id, updated_at) VALUES
      ('gsc-acme', 'acme', 'org-a', 'sc-domain:acme.example', 'connector', '2026-12-01'),
      ('gsc-beta', 'beta', 'org-a', 'https://beta.example/', 'connector', '2026-11-01'),
      ('gsc-quiet', 'quiet', 'org-a', 'https://quiet.example/', 'connector', '2026-10-01'),
      ('gsc-other', 'other', 'org-b', 'sc-domain:other.example', 'connector', '2026-11-01');
    INSERT INTO user (id, name, email, email_verified, product_updates_opt_in)
      VALUES ('connector', 'Connector', 'connector@example.com', 1, 0);
    INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES
      ('m-connector-a', 'org-a', 'connector', 'owner', 0),
      ('m-connector-b', 'org-b', 'connector', 'owner', 0);
  `);
});

afterEach(() => {
  vi.useRealTimers();
});

async function addUser(
  id: string,
  options: {
    role?: string;
    lastProjectId?: string;
    verified?: boolean;
    email?: string;
    productUpdates?: boolean;
    lastActive?: string;
  } = {},
) {
  await testDb.client.execute({
    sql: `INSERT INTO user (id, name, email, email_verified, last_project_id, product_updates_opt_in) VALUES (?, ?, ?, ?, ?, ?)`,
    args: [
      id,
      id,
      options.email ?? `${id}@example.com`,
      options.verified === false ? 0 : 1,
      options.lastProjectId ?? null,
      options.productUpdates === false ? 0 : 1,
    ],
  });
  const lastActive = Date.parse(options.lastActive ?? "2026-12-06");
  await testDb.client.execute({
    sql: `INSERT INTO session (id, expires_at, token, created_at, updated_at, user_id) VALUES (?, ?, ?, ?, ?, ?)`,
    args: [`s-${id}`, lastActive, `t-${id}`, lastActive, lastActive, id],
  });
  await testDb.client.execute({
    sql: `INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES (?, 'org-a', ?, ?, 0)`,
    args: [`m-${id}`, id, options.role ?? "admin"],
  });
}

const sentTo = () =>
  sendWeeklyReportEvent.mock.calls.map(
    ([input]) => `${input.email}: ${input.eventProperties.projectName}`,
  );

const runBatch = (options: { afterUserId?: string; batchSize?: number } = {}) =>
  processWeeklyReportBatch({
    week: TEST_WEEK,
    activeSinceIso: ACTIVE_SINCE_ISO,
    ...options,
  });

describe("processWeeklyReportBatch", () => {
  it("emits one flat Loops event a week about the project the user last opened", async () => {
    await addUser("ann", { lastProjectId: "beta" });

    const first = await runBatch();
    const second = await runBatch();

    expect(first).toEqual({
      nextCursor: null,
      candidates: 1,
      sent: 1,
      skipped: 0,
      failed: 0,
    });
    expect(second.candidates).toBe(0);
    expect(sendWeeklyReportEvent).toHaveBeenCalledTimes(1);
    expect(sendWeeklyReportEvent.mock.lastCall?.[0]).toMatchObject({
      userId: "ann",
      email: "ann@example.com",
      idempotencyKey: "weekly_report:ann:2026-12-07",
      eventProperties: {
        projectName: "Beta",
        siteName: "beta.example",
        dateRange: "Nov 28 – Dec 4, 2026",
        clicks: "45",
        clicksUp: "+29%",
        clicksDown: "",
        // A lower position is better, so 8 → 7.2 is a gain.
        positionUp: "+0.8",
        positionDown: "",
        query1Name: "seo tools",
        query1Gain: "+20 clicks",
        query1Drop: "",
        query2Name: "rank tracker",
        query2Gain: "",
        query2Drop: "−10 clicks",
        query3Name: "",
        page1Name: "/blog",
        page1Gain: "+20 clicks",
        page1Drop: "",
        page2Name: "",
        rankTrackingTotal: "",
        siteAuditIssues: "",
        reportUrl:
          "https://app.example/p/beta/search-performance?range=last_7_days",
      },
    });
  });

  it("falls back to the most recently connected project the user may open", async () => {
    // A project in an organization Lee isn't in any more.
    await addUser("lee", { lastProjectId: "other" });
    // A member who may open Beta only.
    await addUser("pat", { role: "member" });
    await testDb.client.execute(
      `INSERT INTO member_projects (member_id, project_id) VALUES ('m-pat', 'beta')`,
    );

    await runBatch();

    expect(sort(sentTo(), (a, b) => a.localeCompare(b))).toEqual([
      "lee@example.com: Acme",
      "pat@example.com: Beta",
    ]);
  });

  it("skips product-updates-off, unverified, inactive and guest users, and a last project without Search Console", async () => {
    await addUser("updates-off", { productUpdates: false });
    await addUser("inactive", { lastActive: "2026-11-06" });
    await addUser("unverified", { verified: false });
    await addUser("guest", { email: "guest-1@guest.openseo.invalid" });
    await addUser("no-gsc", { lastProjectId: "gamma" });

    await runBatch();

    expect(sendWeeklyReportEvent).not.toHaveBeenCalled();
  });

  it("fails fast on revoked grants and zero-impression sites, and reuses GSC fetches across teammates", async () => {
    await testDb.client.executeMultiple(`
      INSERT INTO user (id, name, email) VALUES ('revoked', 'Revoked', 'revoked@example.com');
      INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ('m-revoked', 'org-a', 'revoked', 'admin', 0);
      UPDATE gsc_connections SET connected_by_user_id = 'revoked' WHERE id = 'gsc-acme';
    `);
    await addUser("a-revoked", { lastProjectId: "acme" });
    await addUser("b-quiet", { lastProjectId: "quiet" });
    await addUser("c-team1", { lastProjectId: "beta" });
    await addUser("d-team2", { lastProjectId: "beta" });

    await runBatch();

    expect(sort(sentTo(), (a, b) => a.localeCompare(b))).toEqual([
      "c-team1@example.com: Beta",
      "d-team2@example.com: Beta",
    ]);
    // 1 call for revoked grant + 1 call for zero-impression site + 5 calls shared by both Beta teammates.
    expect(querySearchAnalytics).toHaveBeenCalledTimes(7);

    const statuses = await testDb.client.execute(
      `SELECT user_id, status FROM weekly_report_sends ORDER BY user_id`,
    );
    expect(statuses.rows.map((send) => [send.user_id, send.status])).toEqual([
      ["a-revoked", "skipped"],
      ["b-quiet", "skipped"],
      ["c-team1", "sent"],
      ["d-team2", "sent"],
    ]);
  });

  it("paginates through users by keyset cursor across batches", async () => {
    await addUser("u1", { lastProjectId: "beta" });
    await addUser("u2", { lastProjectId: "beta" });

    const first = await runBatch({ batchSize: 1 });
    expect(first.nextCursor).toBe("u1");
    expect(first.sent).toBe(1);

    const second = await runBatch({
      afterUserId: first.nextCursor ?? undefined,
      batchSize: 1,
    });
    expect(second.nextCursor).toBe("u2");
    expect(second.sent).toBe(1);

    const third = await runBatch({
      afterUserId: second.nextCursor ?? undefined,
      batchSize: 1,
    });
    expect(third.nextCursor).toBeNull();
    expect(third.candidates).toBe(0);
  });
});

describe("enqueueWeeklyReportWorkflow", () => {
  it("starts once per week and resumes under a retry id if an earlier run errored", async () => {
    const statuses = new Map<string, InstanceStatus["status"]>();
    const instance = (id: string): WorkflowInstance => ({
      id,
      pause: async () => {},
      resume: async () => {},
      terminate: async () => {},
      restart: async () => {},
      sendEvent: async () => {},
      status: async () => {
        const state = statuses.get(id);
        if (!state) throw new Error("workflow instance not found");
        return { status: state };
      },
    });
    const create = vi.fn(
      async (options?: { id?: string; params?: unknown }) => {
        const id = options?.id ?? "generated";
        statuses.set(id, "running");
        return instance(id);
      },
    );
    const workflow: NonNullable<Env["WEEKLY_REPORT_WORKFLOW"]> = {
      get: async (id: string) => instance(id),
      create,
      createBatch: async () => [],
    };
    const fakeEnv: Pick<Env, "WEEKLY_REPORT_WORKFLOW"> = {
      WEEKLY_REPORT_WORKFLOW: workflow,
    };

    await enqueueWeeklyReportWorkflow(fakeEnv);
    await enqueueWeeklyReportWorkflow(fakeEnv);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenLastCalledWith({
      id: "weekly-report-2026-12-07",
      params: { week: TEST_WEEK, activeSinceIso: ACTIVE_SINCE_ISO },
    });

    statuses.set("weekly-report-2026-12-07", "errored");
    await enqueueWeeklyReportWorkflow(fakeEnv);
    expect(create).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenLastCalledWith({
      id: "weekly-report-2026-12-07-r1",
      params: { week: TEST_WEEK, activeSinceIso: ACTIVE_SINCE_ISO },
    });
  });
});
