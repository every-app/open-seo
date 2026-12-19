import { readFileSync } from "node:fs";
import type { Client, InValue } from "@libsql/client";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { FeatureFlag } from "@/server/lib/featureFlags";
import { LocalSeoRepository as repo } from "../repositories/LocalSeoRepository";
import { claimDueTracker } from "../repositories/localScheduleQueries";
import { LocalSeoService } from "./LocalSeoService";
import { runScheduledLocalChecks } from "./scheduledLocalChecks";

type WorkflowCreateCall = {
  id: string;
  params: { checkId: string; customer: { projectId?: string } };
};

const mocks = vi.hoisted(() => ({
  client: null as Client | null,
  database: null as LibSQLDatabase | null,
  createWorkflow:
    vi.fn<(opts: WorkflowCreateCall) => Promise<{ id: string }>>(),
  workflowStatus: vi.fn<() => Promise<{ status: string }>>(),
  terminateWorkflow: vi.fn<() => Promise<void>>(),
  hosted: vi.fn<() => Promise<boolean>>(),
  hasPaidPlan: vi.fn<(organizationId: string) => Promise<boolean>>(),
  credits: vi.fn<
    (organizationId: string) => Promise<{
      monthlyRemaining: number;
      topupRemaining: number;
      topupBudgetReached: boolean;
    }>
  >(),
  creditsExhausted: vi.fn<() => Promise<void>>(),
  flagOn: vi.fn<(flag: string, fallback: boolean) => Promise<boolean>>(),
}));

vi.mock("@/db", async () => {
  const { createClient } = await import("@libsql/client");
  const { drizzle } = await import("drizzle-orm/libsql");
  mocks.client = createClient({ url: "file::memory:" });
  mocks.database = drizzle(mocks.client);
  return { db: mocks.database };
});
vi.mock("@/db/runBatch", () => ({
  runBatch: async (
    build: (
      tx: Pick<LibSQLDatabase, "insert" | "update" | "delete">,
    ) => { toSQL: () => { sql: string; params: InValue[] } }[],
  ) => {
    if (!mocks.database || !mocks.client)
      throw new Error("Database not initialized");
    await mocks.client.batch(
      build(mocks.database).map((query) => {
        const { sql, params } = query.toSQL();
        return { sql, args: params };
      }),
      "write",
    );
  },
}));
vi.mock("cloudflare:workers", () => ({
  env: {
    FLAGS: { getBooleanValue: mocks.flagOn },
    LOCAL_RANK_WORKFLOW: {
      create: mocks.createWorkflow,
      get: async () => ({
        status: mocks.workflowStatus,
        terminate: mocks.terminateWorkflow,
      }),
    },
  },
}));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: mocks.hosted,
}));
vi.mock("@/server/billing/subscription", () => ({
  customerHasPaidPlan: mocks.hasPaidPlan,
  getOrCreateOrganizationCustomer: async (customer: {
    organizationId: string;
  }) => ({ id: customer.organizationId }),
  getUsageCreditsRemaining: mocks.credits,
}));
vi.mock("@/server/email/onboarding-drip", () => ({
  sendCreditsExhaustedEvent: mocks.creditsExhausted,
}));

const client = mocks.client;
if (!client) throw new Error("Database not initialized");

const business = {
  title: "Branch Books",
  address: "Portland",
  cid: "own-listing",
  placeId: null,
  latitude: 45.52,
  longitude: -122.68,
};

async function seedTracker(opts: {
  projectId?: string;
  title?: string;
  gridSize?: 3 | 5;
  keywords?: string[];
  scheduleInterval: "daily" | "weekly" | "monthly" | "manual";
  nextCheckAt: string | null;
}) {
  const projectId = opts.projectId ?? "project-a";
  const tracker = await LocalSeoService.createTracker(
    {
      projectId,
      business: { ...business, title: opts.title ?? business.title },
      keywords: opts.keywords ?? ["bookstore"],
      gridSize: opts.gridSize ?? 3,
      spacingKm: 2,
    },
    "en",
  );
  await repo.updateTrackerSettings(projectId, tracker.id, {
    scheduleInterval: opts.scheduleInterval,
    nextCheckAt: opts.nextCheckAt,
  });
  return tracker;
}

const PAST_ANCHOR = "2026-12-04T06:00:00.000Z";
const OLDER_ANCHOR = "2026-12-03T06:00:00.000Z";
const FUTURE_ANCHOR = "2099-01-01T06:00:00.000Z";

beforeAll(async () => {
  await client.executeMultiple(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE projects (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL, archived_at TEXT);
    ${readFileSync("drizzle/sqlite/0060_reflective_wrecker.sql", "utf8")}
    ${readFileSync("drizzle/sqlite/0081_bitter_bill_hollister.sql", "utf8")}
  `);
});
afterAll(() => client.close());

beforeEach(async () => {
  mocks.createWorkflow.mockResolvedValue({ id: "wf" });
  mocks.workflowStatus.mockResolvedValue({ status: "running" });
  mocks.terminateWorkflow.mockResolvedValue(undefined);
  mocks.hosted.mockResolvedValue(true);
  mocks.hasPaidPlan.mockResolvedValue(true);
  mocks.credits.mockResolvedValue({
    monthlyRemaining: 10_000,
    topupRemaining: 0,
    topupBudgetReached: false,
  });
  mocks.creditsExhausted.mockResolvedValue(undefined);
  mocks.flagOn.mockResolvedValue(false);
  await client.executeMultiple(`
    DELETE FROM projects;
    INSERT INTO projects VALUES
      ('project-a', 'org-a', NULL),
      ('project-a2', 'org-a', NULL),
      ('project-b', 'org-b', NULL),
      ('project-archived', 'org-a', '2026-01-01T00:00:00.000Z');
  `);
});

describe("runScheduledLocalChecks", () => {
  it("starts due scheduled trackers oldest-first and ignores manual, future, and archived projects", async () => {
    const dueLater = await seedTracker({
      title: "Later",
      scheduleInterval: "weekly",
      nextCheckAt: PAST_ANCHOR,
    });
    const dueEarlier = await seedTracker({
      projectId: "project-a2",
      title: "Earlier",
      scheduleInterval: "weekly",
      nextCheckAt: OLDER_ANCHOR,
    });
    const manual = await seedTracker({
      title: "Manual",
      scheduleInterval: "manual",
      nextCheckAt: PAST_ANCHOR,
    });
    const future = await seedTracker({
      title: "Future",
      scheduleInterval: "weekly",
      nextCheckAt: FUTURE_ANCHOR,
    });
    const archived = await seedTracker({
      projectId: "project-archived",
      title: "Archived",
      scheduleInterval: "weekly",
      nextCheckAt: PAST_ANCHOR,
    });

    await runScheduledLocalChecks();

    expect(mocks.createWorkflow).toHaveBeenCalledTimes(2);
    // One Autumn plan check memoized for both org-a trackers.
    expect(mocks.hasPaidPlan).toHaveBeenCalledTimes(1);
    expect(
      mocks.createWorkflow.mock.calls[0][0].params.customer.projectId,
    ).toBe("project-a2");
    expect(
      mocks.createWorkflow.mock.calls[1][0].params.customer.projectId,
    ).toBe("project-a");

    const updatedEarlier = await repo.getTracker("project-a2", dueEarlier.id);
    const updatedLater = await repo.getTracker("project-a", dueLater.id);
    expect(Date.parse(updatedEarlier?.nextCheckAt ?? "")).toBeGreaterThan(
      Date.now(),
    );
    expect(Date.parse(updatedLater?.nextCheckAt ?? "")).toBeGreaterThan(
      Date.now(),
    );
    // Preserves the 06:00 UTC anchor without drifting to current clock time.
    expect(updatedEarlier?.nextCheckAt).toMatch(/T06:00:00\.000Z$/);

    expect((await repo.getTracker("project-a", manual.id))?.nextCheckAt).toBe(
      PAST_ANCHOR,
    );
    expect(
      await claimDueTracker({
        trackerId: manual.id,
        projectId: "project-a",
        observedNextCheckAt: PAST_ANCHOR,
        nextCheckAt: FUTURE_ANCHOR,
      }),
    ).toBe(false);
    expect((await repo.getTracker("project-a", future.id))?.nextCheckAt).toBe(
      FUTURE_ANCHOR,
    );
    expect(
      (await repo.getTracker("project-archived", archived.id))?.nextCheckAt,
    ).toBe(PAST_ANCHOR);
  });

  it("does nothing while the pause feature flag is enabled", async () => {
    mocks.flagOn.mockImplementation(
      async (flag: string) =>
        flag === (FeatureFlag.PauseScheduledLocalChecks as string),
    );
    const tracker = await seedTracker({
      scheduleInterval: "weekly",
      nextCheckAt: PAST_ANCHOR,
    });

    await runScheduledLocalChecks();

    expect(mocks.createWorkflow).not.toHaveBeenCalled();
    expect((await repo.getTracker("project-a", tracker.id))?.nextCheckAt).toBe(
      PAST_ANCHOR,
    );
  });

  it("skips free plans with plan_required, preserves slot on plan-check errors, and bypasses billing in self-hosted mode", async () => {
    const freeTracker = await seedTracker({
      projectId: "project-a",
      scheduleInterval: "weekly",
      nextCheckAt: PAST_ANCHOR,
    });
    const errorTracker = await seedTracker({
      projectId: "project-b",
      scheduleInterval: "weekly",
      nextCheckAt: PAST_ANCHOR,
    });
    mocks.hasPaidPlan.mockImplementation(async (orgId: string) => {
      if (orgId === "org-b") throw new Error("Autumn down");
      return false;
    });

    await runScheduledLocalChecks();

    expect(mocks.createWorkflow).not.toHaveBeenCalled();
    const afterFree = await repo.getTracker("project-a", freeTracker.id);
    expect(afterFree?.lastSkipReason).toBe("plan_required");
    expect(Date.parse(afterFree?.nextCheckAt ?? "")).toBeGreaterThan(
      Date.now(),
    );

    // Transient plan error keeps the original due timestamp so it retries.
    const afterErr = await repo.getTracker("project-b", errorTracker.id);
    expect(afterErr?.nextCheckAt).toBe(PAST_ANCHOR);
    expect(afterErr?.lastSkipReason).toBeNull();

    // Self-hosted runs the still-due tracker without touching Autumn.
    mocks.hosted.mockResolvedValue(false);
    await runScheduledLocalChecks();
    expect(mocks.createWorkflow).toHaveBeenCalledTimes(1);
    expect(mocks.hasPaidPlan).toHaveBeenCalledTimes(2);
  });

  it("records no_keywords and insufficient_credits skips and sends credits-exhausted email unless auto-reload budget was reached", async () => {
    const emptyTracker = await seedTracker({
      keywords: [],
      scheduleInterval: "weekly",
      nextCheckAt: OLDER_ANCHOR,
    });
    const noCreditsTracker = await seedTracker({
      projectId: "project-a",
      scheduleInterval: "weekly",
      nextCheckAt: PAST_ANCHOR,
    });
    const budgetReachedTracker = await seedTracker({
      projectId: "project-b",
      scheduleInterval: "weekly",
      nextCheckAt: PAST_ANCHOR,
    });
    mocks.credits.mockImplementation(async (orgId: string) => ({
      monthlyRemaining: 0,
      topupRemaining: 0,
      topupBudgetReached: orgId === "org-b",
    }));

    await runScheduledLocalChecks();

    expect(mocks.createWorkflow).not.toHaveBeenCalled();
    expect(
      (await repo.getTracker("project-a", emptyTracker.id))?.lastSkipReason,
    ).toBe("no_keywords");
    expect(
      (await repo.getTracker("project-a", noCreditsTracker.id))?.lastSkipReason,
    ).toBe("insufficient_credits");
    expect(
      (await repo.getTracker("project-b", budgetReachedTracker.id))
        ?.lastSkipReason,
    ).toBe("insufficient_credits");
    expect(mocks.creditsExhausted).toHaveBeenCalledTimes(1);
    expect(mocks.creditsExhausted).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: "org-a" }),
    );
  });

  it("restores nextCheckAt when a check is already running so the next tick retries", async () => {
    const tracker = await seedTracker({
      scheduleInterval: "weekly",
      nextCheckAt: PAST_ANCHOR,
    });
    await LocalSeoService.startCheck(
      {
        projectId: "project-a",
        trackerId: tracker.id,
        requestId: crypto.randomUUID(),
        maxCostCredits: 100,
      },
      {
        projectId: "project-a",
        organizationId: "org-a",
        userId: "user-a",
        userEmail: "a@example.com",
      },
    );

    await runScheduledLocalChecks();

    // Only the manual check started; scheduled slot was restored.
    expect(mocks.createWorkflow).toHaveBeenCalledTimes(1);
    expect((await repo.getTracker("project-a", tracker.id))?.nextCheckAt).toBe(
      PAST_ANCHOR,
    );
  });

  it("rejects split credit pools that cannot fit a single batch and preserves slot on transient credit lookup errors", async () => {
    // 4 keywords × 5×5 grid = 100 searches -> 1 batch needing 77 credits.
    const splitTracker = await seedTracker({
      projectId: "project-a",
      gridSize: 5,
      keywords: ["kw1", "kw2", "kw3", "kw4"],
      scheduleInterval: "weekly",
      nextCheckAt: PAST_ANCHOR,
    });
    const errTracker = await seedTracker({
      projectId: "project-b",
      scheduleInterval: "monthly",
      nextCheckAt: PAST_ANCHOR,
    });
    mocks.credits.mockImplementation(async (orgId: string) => {
      if (orgId === "org-b") throw new Error("Autumn balance timeout");
      // 40 + 40 = 80 >= 77 total, but neither pool can hold the 77-credit batch.
      return {
        monthlyRemaining: 40,
        topupRemaining: 40,
        topupBudgetReached: false,
      };
    });

    await runScheduledLocalChecks();

    expect(mocks.createWorkflow).not.toHaveBeenCalled();
    expect(
      (await repo.getTracker("project-a", splitTracker.id))?.lastSkipReason,
    ).toBe("insufficient_credits");
    // Transient balance read error leaves nextCheckAt intact for retry next tick.
    const afterErr = await repo.getTracker("project-b", errTracker.id);
    expect(afterErr?.nextCheckAt).toBe(PAST_ANCHOR);
    expect(afterErr?.lastSkipReason).toBeNull();
  });

  it("enforces the per-tick search budget while never starving a full 500-search tracker", async () => {
    const fullKeywords = Array.from({ length: 20 }, (_, i) => `kw ${i + 1}`);
    const big = await seedTracker({
      title: "Big",
      gridSize: 5,
      keywords: fullKeywords,
      scheduleInterval: "weekly",
      nextCheckAt: OLDER_ANCHOR,
    });
    const next = await seedTracker({
      projectId: "project-b",
      title: "Next",
      gridSize: 3,
      keywords: ["bookstore"],
      scheduleInterval: "weekly",
      nextCheckAt: PAST_ANCHOR,
    });

    await runScheduledLocalChecks();

    expect(mocks.createWorkflow).toHaveBeenCalledTimes(1);
    const updatedBig = await repo.getTracker("project-a", big.id);
    expect(Date.parse(updatedBig?.nextCheckAt ?? "")).toBeGreaterThan(
      Date.now(),
    );
    expect((await repo.getTracker("project-b", next.id))?.nextCheckAt).toBe(
      PAST_ANCHOR,
    );
  });
});
