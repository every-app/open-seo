import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuditRepository as repo } from "../repositories/AuditRepository";
import { saveSchedule } from "./auditSchedule";
import { runScheduledSiteAudits } from "./scheduledSiteAudits";
import { AppError } from "@/server/lib/errors";
import { AuditSkipReason as Skip } from "@/shared/audit-schedule";
import { saveAuditScheduleSchema } from "@/types/schemas/audit";

const { testDb, m } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return {
    testDb: await createAiVisibilityTestDb(),
    m: {
      hosted: vi.fn(),
      paid: vi.fn(),
      customer: vi.fn(),
      balance: vi.fn(),
      notify: vi.fn(),
      paused: vi.fn(),
      render: vi.fn(),
      provider: vi.fn(),
      start: vi.fn(),
      lock: vi.fn(),
      credential: vi.fn(),
    },
  };
});
vi.mock("cloudflare:workers", () => ({
  env: { FLAGS: { getBooleanValue: m.paused }, SITE_AUDIT_WORKFLOW: {} },
}));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({}));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: m.hosted,
}));
vi.mock("@/server/billing/subscription", () => ({
  customerHasPaidPlan: m.paid,
  getOrCreateOrganizationCustomer: m.customer,
  getUsageCreditsRemaining: m.balance,
}));
vi.mock("@/server/email/onboarding-drip", () => ({
  sendCreditsExhaustedEvent: m.notify,
}));
vi.mock("@/server/lib/audit/rendering-policy", () => ({
  isAuditRenderingAllowed: m.render,
}));
vi.mock("@/server/lib/audit/rendering-billing", () => ({
  lockRenderingCredits: m.lock,
  releaseRenderingLocks: vi.fn(),
}));
vi.mock("@/server/lib/provider-access", () => ({
  hasDataforseoAccess: m.provider,
}));
vi.mock("@/server/lib/audit/url-policy", () => ({
  normalizeAndValidateStartUrl: async (url: string) => url,
}));
vi.mock("./CrawlerCredentialService", () => ({
  CrawlerCredentialService: { resolveCrawlerAccess: m.credential },
}));
vi.mock("@/server/lib/startWorkflow", () => ({ startWorkflow: m.start }));
vi.mock("@/server/lib/audit/progress-kv", () => ({ AuditProgressKV: {} }));

const customer = {
  organizationId: "organization",
  projectId: "project",
  userEmail: "user@example.com",
  userId: "user",
};
const slot = "2026-03-01T17:00:00.000Z";
const now = "2026-03-08T16:15:00.000Z";
const settings = {
  scheduleInterval: "weekly",
  nextRunAt: slot,
  startUrl: "https://example.com/",
  scope: "domain",
  excludePaths: "[]",
  renderJavaScript: false,
  lighthouseStrategy: "none",
  maxPages: 50,
} as const;
const read = () => repo.schedules.get("project");
const edit = async (
  changes: Partial<Parameters<typeof repo.schedules.updateSlot>[0]>,
) =>
  repo.schedules.save(await read(), {
    ...settings,
    ...changes,
    scheduleInterval: settings.scheduleInterval,
    nextRunAt: slot,
  });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(now));
  await testDb.seedProject();
  await repo.schedules.save({ projectId: "project", revision: 0 }, settings);
  m.paused.mockResolvedValue(false);
  m.hosted.mockResolvedValue(true);
  m.paid.mockResolvedValue(true);
  m.customer.mockResolvedValue({ id: "organization" });
  m.balance.mockResolvedValue({ monthlyRemaining: 200, topupRemaining: 100 });
  m.render.mockResolvedValue(true);
  m.provider.mockResolvedValue(true);
  m.lock.mockResolvedValue([]);
  m.start.mockResolvedValue(undefined);
  m.credential.mockResolvedValue(null);
});
afterEach(() => {
  vi.useRealTimers();
});

it("keeps the absolute weekly anchor across daylight saving and creates only one run for competing ticks", async () => {
  await Promise.all([runScheduledSiteAudits(), runScheduledSiteAudits()]);
  expect(m.start).toHaveBeenCalledOnce();
  expect(m.balance).not.toHaveBeenCalled();
  expect(await read()).toMatchObject({
    lastScheduledRunAt: now,
    nextRunAt: "2026-03-08T17:00:00.000Z",
  });
  expect(await repo.getAuditsByProject("project")).toMatchObject([
    { trigger: "scheduled", scheduledFor: slot, startedByUserId: "system" },
  ]);
});

it("coalesces missed months and never checks Autumn on self-hosted installs", async () => {
  m.hosted.mockResolvedValue(false);
  await repo.schedules.save(await read(), {
    ...settings,
    scheduleInterval: "monthly",
    nextRunAt: "2026-01-31T10:00:00.000Z",
    lighthouseStrategy: "auto",
  });
  await runScheduledSiteAudits();
  expect((await read()).nextRunAt).toBe("2026-03-31T10:00:00.000Z");
  expect(m.start).toHaveBeenCalledOnce();
  expect(m.customer).not.toHaveBeenCalled();
  expect(m.paid).not.toHaveBeenCalled();
  expect(m.balance).not.toHaveBeenCalled();
});

it("saves edits without changing the slot or launching, then disables without checking billing", async () => {
  const input = saveAuditScheduleSchema.parse({
    ...settings,
    projectId: "project",
    revision: 1,
    excludePaths: ["/shop", "/shop"],
    maxPages: 100,
  });
  await saveSchedule(customer, input);
  expect(await read()).toMatchObject({
    maxPages: 100,
    nextRunAt: slot,
    excludePaths: '["/shop"]',
  });
  await expect(saveSchedule(customer, input)).rejects.toMatchObject({
    code: "CONFLICT",
  });
  m.paid.mockRejectedValue(new Error("billing outage"));
  await saveSchedule(customer, {
    projectId: "project",
    scheduleInterval: "manual",
    revision: 2,
  });
  expect((await read()).nextRunAt).toBeNull();
  expect(m.start).not.toHaveBeenCalled();
});

it("leaves paused slots untouched", async () => {
  m.paused.mockResolvedValue(true);
  await runScheduledSiteAudits();
  expect(m.paused).toHaveBeenCalledWith(
    "pause-scheduled-site-audits",
    false,
    undefined,
  );
  expect(m.paid).not.toHaveBeenCalled();
  expect((await read()).revision).toBe(1);
});

it("advances a free workspace without requesting credits", async () => {
  m.paid.mockResolvedValue(false);
  await runScheduledSiteAudits();
  expect(await read()).toMatchObject({
    lastSkipReason: Skip.PlanRequired,
    nextRunAt: "2026-03-08T17:00:00.000Z",
  });
  expect(m.balance).not.toHaveBeenCalled();
  expect(m.start).not.toHaveBeenCalled();
});

it("requires whole Lighthouse calls in each pool after the rendering hold", async () => {
  await edit({ renderJavaScript: true, lighthouseStrategy: "auto" });
  m.balance.mockResolvedValue({ monthlyRemaining: 65, topupRemaining: 139 });
  await runScheduledSiteAudits();
  expect((await read()).lastSkipReason).toBe(Skip.InsufficientCredits);
  expect(m.notify).toHaveBeenCalledOnce();
  expect(m.lock).not.toHaveBeenCalled();
});

it("skips a refused rendering hold without a second credit notice", async () => {
  await edit({ renderJavaScript: true });
  m.lock.mockRejectedValue(new AppError("INSUFFICIENT_CREDITS"));
  await runScheduledSiteAudits();
  expect((await read()).lastSkipReason).toBe(Skip.InsufficientCredits);
  expect(m.notify).not.toHaveBeenCalled();
  expect(await repo.getAuditsByProject("project")).toEqual([]);
});

it.each([
  ["running", null],
  ["failed", Skip.CapacityReached],
])(
  "distinguishes %s reservations from retained history",
  async (status, reason) => {
    await testDb.client.executeMultiple(`
    INSERT INTO projects (id,organization_id,name) VALUES ('other','organization','Other');
    INSERT INTO audits(id,project_id,started_by_user_id,start_url,pages_total,status)
      VALUES ('a','other','user','https://example.org/',100000,'${status}');
  `);
    await runScheduledSiteAudits();
    const schedule = await read();
    expect(schedule.lastSkipReason).toBe(reason);
    expect(schedule.nextRunAt === slot).toBe(reason === null);
    expect(m.start).not.toHaveBeenCalled();
  },
);

it("defers a failed plan read without changing the slot", async () => {
  m.paid.mockRejectedValue(new Error("billing outage"));
  await runScheduledSiteAudits();
  expect(await read()).toMatchObject({
    nextRunAt: slot,
    retryAfter: "2026-03-08T16:20:00.000Z",
  });
  expect(await repo.schedules.listDue(now)).toEqual([]);
});

it("restores the original slot when a manual start races the claim", async () => {
  m.credential.mockImplementationOnce(async () => {
    await testDb.client.execute(
      "INSERT INTO audits (id,project_id,started_by_user_id,start_url,status) VALUES ('a','project','user','https://example.org/','running')",
    );
    return null;
  });
  await runScheduledSiteAudits();
  expect(await read()).toMatchObject({
    nextRunAt: slot,
    retryAfter: "2026-03-08T16:20:00.000Z",
  });
  expect(m.start).not.toHaveBeenCalled();
});

it("consumes the slot when workflow dispatch is uncertain", async () => {
  m.start.mockRejectedValue(new Error("lost reply"));
  await runScheduledSiteAudits();
  expect(await read()).toMatchObject({
    lastSkipReason: Skip.StartFailed,
    retryAfter: null,
    nextRunAt: "2026-03-08T17:00:00.000Z",
  });
});

it.each([
  [{ renderJavaScript: true }, Skip.RendererUnavailable],
  [{ lighthouseStrategy: "auto" as const }, Skip.ProviderUnavailable],
  [{ excludePaths: "not JSON" }, Skip.InvalidSettings],
] as const)(
  "does not silently remove unavailable options (%s)",
  async (options, reason) => {
    m.provider.mockResolvedValue(false);
    m.render.mockResolvedValue(false);
    await edit(options);
    await runScheduledSiteAudits();
    expect((await read()).lastSkipReason).toBe(reason);
    expect(m.start).not.toHaveBeenCalled();
  },
);

it("limits one tick to one rendered and two total launches across organizations", async () => {
  await edit({ renderJavaScript: true });
  for (const id of ["second", "third", "fourth"]) {
    await testDb.client.executeMultiple(`
      INSERT INTO organization(id,name,slug,created_at) VALUES ('${id}','${id}','${id}',0);
      INSERT INTO projects(id,organization_id,name) VALUES ('z-${id}','${id}','${id}');
    `);
    await repo.schedules.save(
      { projectId: "z-" + id, revision: 0 },
      { ...settings, renderJavaScript: id === "fourth" },
    );
  }
  await runScheduledSiteAudits();
  expect(m.start).toHaveBeenCalledTimes(2);
  expect(m.lock).toHaveBeenCalledOnce();
  expect(await repo.schedules.listDue(now)).toHaveLength(2);
});

it("does not claim work at the global high-water mark", async () => {
  await testDb.client.executeMultiple(`
    INSERT INTO projects(id,organization_id,name) VALUES ('other','organization','Other');
    WITH RECURSIVE runs(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM runs WHERE n<8)
    INSERT INTO audits(id,project_id,started_by_user_id,start_url,status)
      SELECT n,'other','user','https://example.org/','running' FROM runs;
  `);
  await runScheduledSiteAudits();
  expect((await read()).revision).toBe(1);
  expect(m.start).not.toHaveBeenCalled();
});
