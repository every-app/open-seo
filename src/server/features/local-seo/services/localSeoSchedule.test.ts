import { readFileSync } from "node:fs";
import type { WorkflowStep } from "cloudflare:workers";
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
import { AppError } from "@/server/lib/errors";
import { LocalRankWorkflow } from "@/server/workflows/LocalRankWorkflow";
import {
  LocalCheckTrigger,
  LocalPointStatus,
  LocalScanStatus,
} from "@/shared/local-seo";
import { LocalSeoRepository as repo } from "../repositories/LocalSeoRepository";
import { recordScheduledSkipReason } from "../repositories/localScheduleQueries";
import { LocalSeoService } from "./LocalSeoService";
import {
  collectLocalQueuedRound,
  failLocalPoints,
  finalizeLocalCheck,
  postLocalQueuedBatch,
  prepareLocalCheck,
} from "./localSeoCollection";
import { runScheduledLocalChecks } from "./scheduledLocalChecks";

const mocks = vi.hoisted(() => ({
  client: null as Client | null,
  database: null as LibSQLDatabase | null,
  createWorkflow: vi.fn<() => Promise<{ id: string }>>(),
  workflowStatus: vi.fn<() => Promise<{ status: string }>>(),
  postQueued: vi.fn(),
  fetchQueued: vi.fn(),
  hosted: vi.fn<() => Promise<boolean>>(),
}));

vi.mock("@/db", async () => {
  const { createClient } = await import("@libsql/client");
  const { drizzle } = await import("drizzle-orm/libsql");
  mocks.client = createClient({ url: "file::memory:" });
  mocks.database = drizzle(mocks.client);
  return { db: mocks.database, withPgClient: (fn: () => unknown) => fn() };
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
  WorkflowEntrypoint: vi.fn(),
  env: {
    FLAGS: { getBooleanValue: async () => false },
    LOCAL_RANK_WORKFLOW: {
      create: mocks.createWorkflow,
      get: async () => ({ status: mocks.workflowStatus }),
    },
  },
}));
vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: () => ({
    serp: { localRankCheckTaskPost: mocks.postQueued },
  }),
  fetchLocalSerpTaskResult: mocks.fetchQueued,
}));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: mocks.hosted,
}));

const customer = {
  projectId: "project-a",
  organizationId: "org-a",
  userId: "user-a",
  userEmail: "test@example.com",
};
const business = {
  title: "Branch Books",
  address: "Portland",
  cid: "own-listing",
  placeId: null,
  latitude: 45.52,
  longitude: -122.68,
};
const client = mocks.client;
if (!client) throw new Error("Database not initialized");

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
  mocks.createWorkflow.mockResolvedValue({ id: "workflow" });
  mocks.workflowStatus.mockResolvedValue({ status: "running" });
  mocks.postQueued.mockResolvedValue([]);
  mocks.fetchQueued.mockResolvedValue({ status: "pending" });
  mocks.hosted.mockResolvedValue(false);
  await client.executeMultiple(
    "DELETE FROM projects; INSERT INTO projects VALUES ('project-a', 'org-a', NULL), ('project-b', 'org-b', NULL);",
  );
});

function createTracker(keywords: string[], gridSize: 3 | 5 = 3) {
  return LocalSeoService.createTracker(
    {
      projectId: customer.projectId,
      business,
      keywords,
      gridSize,
      spacingKm: 2,
    },
    "en",
  );
}

async function startScheduledCheck(keywords: string[], gridSize: 3 | 5 = 3) {
  const tracker = await createTracker(keywords, gridSize);
  await repo.updateTrackerSettings(customer.projectId, tracker.id, {
    scheduleInterval: "weekly",
    nextCheckAt: "2026-12-01T06:00:00.000Z",
  });
  await runScheduledLocalChecks();
  const [check] = await repo.listChecks(customer.projectId, tracker.id);
  return check;
}

async function runWorkflow(checkId: string, failedStep?: string) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only do and sleep run in this workflow
  const step = {
    do: async (
      name: string,
      ...args: [() => Promise<unknown>] | [unknown, () => Promise<unknown>]
    ) => {
      if (name === failedStep) throw new Error("Step retries exhausted");
      return args.length === 1 ? args[0]() : args[1]();
    },
    sleep: async () => {},
  } as unknown as WorkflowStep;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the mocked base class does not use its bindings
  const workflow = new LocalRankWorkflow({} as ExecutionContext, {} as Env);
  await workflow.run(
    {
      instanceId: checkId,
      timestamp: new Date(),
      payload: { checkId, customer },
    },
    step,
  );
}

function acceptFirstTask({ tasks }: { tasks: { tag: string }[] }) {
  return [{ tag: tasks[0].tag, taskId: "task-0" }];
}

describe("local SEO schedule management and queued collection", () => {
  const area = {
    gridSize: 5 as const,
    spacingKm: 2,
    latitude: business.latitude,
    longitude: business.longitude,
  };

  it("does not save an area when the accompanying schedule is invalid", async () => {
    const { projectId, id: trackerId } = await createTracker(["bookstore"]);
    await expect(
      LocalSeoService.updateSettings({
        projectId,
        trackerId,
        area,
        schedule: { interval: "weekly", time: { hour: 9, minute: 30 } },
      }),
    ).rejects.toThrow("needs a weekday");
    expect((await repo.getTracker(projectId, trackerId))?.gridSize).toBe(3);
  });

  it("allows only schedule changes during a check and preserves the anchor when unchanged", async () => {
    const { projectId, trackerId } = await startScheduledCheck(["bookstore"]);
    const getTracker = () => LocalSeoService.getTracker(projectId, trackerId);
    const target = { projectId, trackerId };
    await expect(
      LocalSeoService.updateSettings({
        ...target,
        area,
        schedule: { interval: "daily" },
      }),
    ).rejects.toThrow("Wait for the current check");
    expect((await getTracker()).tracker.scheduleInterval).toBe("weekly");

    await LocalSeoService.updateSettings({
      ...target,
      schedule: {
        interval: "weekly",
        time: { weekday: 1, hour: 9, minute: 30, timeZone: "UTC" },
      },
    });
    const first = await getTracker();
    expect(first.tracker.scheduleInterval).toBe("weekly");
    expect(first.tracker.nextCheckAt).not.toBeNull();

    // Re-saving the same interval without a new scheduleTime keeps the anchor.
    await LocalSeoService.updateSettings({
      ...target,
      schedule: { interval: "weekly" },
    });
    const same = await getTracker();
    expect(same.tracker.nextCheckAt).toBe(first.tracker.nextCheckAt);

    // Switching to manual clears nextCheckAt.
    await LocalSeoService.updateSettings({
      ...target,
      schedule: { interval: "manual" },
    });
    const manual = await getTracker();
    expect(manual.tracker.scheduleInterval).toBe("manual");
    expect(manual.tracker.nextCheckAt).toBeNull();

    // Another project cannot change this tracker's schedule.
    await expect(
      LocalSeoService.updateSettings({
        projectId: "project-b",
        trackerId,
        schedule: { interval: "daily" },
      }),
    ).rejects.toThrow("not found in this project");
  });

  it("clears a no_keywords skip reason once keywords are added", async () => {
    const tracker = await createTracker([]);
    await repo.updateTrackerSettings(customer.projectId, tracker.id, {
      scheduleInterval: "weekly",
      nextCheckAt: "2026-12-20T06:00:00.000Z",
      lastSkipReason: "no_keywords",
    });
    await LocalSeoService.updateKeywords({
      projectId: customer.projectId,
      trackerId: tracker.id,
      keywords: ["bookstore"],
    });
    const updated = await LocalSeoService.getTracker(
      customer.projectId,
      tracker.id,
    );
    expect(updated.tracker.lastSkipReason).toBeNull();
  });

  it("posts, polls, and idempotently saves standard-queue points for scheduled checks", async () => {
    const check = await startScheduledCheck(["bookstore"]);
    expect(check?.trigger).toBe(LocalCheckTrigger.Scheduled);

    const prepared = await prepareLocalCheck(customer.projectId, check.id);
    expect(prepared.trigger).toBe(LocalCheckTrigger.Scheduled);
    const [plan] = prepared.plans;
    const queuedPoints = plan.points.map((point) => ({
      pointId: point.id,
      scanId: plan.scanId,
      keyword: plan.keyword,
      latitude: point.latitude,
      longitude: point.longitude,
    }));

    // Reject the last point at post time; accept the first 8. Post performs no
    // DB writes so a DB blip cannot discard paid task IDs.
    mocks.postQueued.mockResolvedValue(
      queuedPoints.slice(0, 8).map((point, index) => ({
        tag: point.pointId,
        taskId: `task-${index}`,
      })),
    );
    const posted = await postLocalQueuedBatch(
      prepared.tracker,
      queuedPoints,
      customer,
    );
    expect(posted.status).toBe("ok");
    if (posted.status !== "ok") return;
    expect(posted.tasks).toHaveLength(8);
    expect(posted.rejectedPointIds).toEqual([queuedPoints[8].pointId]);
    // Rejected point stays pending until the separate retryable step fails it.
    expect((await repo.getPoints(plan.scanId))[8]?.status).toBe(
      LocalPointStatus.Pending,
    );
    await failLocalPoints(
      posted.rejectedPointIds.map((pointId) => ({ id: pointId })),
    );
    const pending = posted.tasks;

    // Round 1: task-0 completes, task-1 fails, task-2 throws transiently, rest pending.
    mocks.fetchQueued.mockImplementation(async (taskId: string) => {
      if (taskId === "task-0") {
        return {
          status: "completed",
          items: [
            { title: business.title, cid: business.cid, rank_absolute: 2 },
          ],
        };
      }
      if (taskId === "task-1") {
        return { status: "failed", message: "Upstream error" };
      }
      if (taskId === "task-2") {
        throw new Error("Network blip");
      }
      return { status: "pending" };
    });

    const round1Remaining = await collectLocalQueuedRound(
      prepared.tracker,
      pending,
    );
    expect(round1Remaining).toHaveLength(6);
    expect(mocks.fetchQueued).toHaveBeenCalledWith("task-0", {
      maxServerErrorRetries: 0,
    });

    // A retried chunk should only fetch the points still pending.
    await collectLocalQueuedRound(prepared.tracker, pending.slice(0, 3));
    expect(mocks.fetchQueued).toHaveBeenCalledTimes(pending.length + 1);
    expect(mocks.fetchQueued.mock.lastCall?.[0]).toBe("task-2");

    // Round 2: remaining tasks complete.
    mocks.fetchQueued.mockResolvedValue({
      status: "completed",
      items: [{ title: business.title, cid: business.cid, rank_absolute: 3 }],
    });
    const round2Remaining = await collectLocalQueuedRound(
      prepared.tracker,
      round1Remaining,
    );
    expect(round2Remaining).toEqual([]);

    await finalizeLocalCheck(customer.projectId, check.id);
    const saved = await LocalSeoService.getScan(
      customer.projectId,
      plan.scanId,
    );
    expect(saved.scan.status).toBe(LocalScanStatus.Partial);
    expect(
      saved.points.filter((p) => p.status === LocalPointStatus.Completed),
    ).toHaveLength(7);
    expect(
      saved.points.filter((p) => p.status === LocalPointStatus.Failed),
    ).toHaveLength(2);
    expect(saved.points[0]?.rank).toBe(2);
  });

  it("keeps paid results and releases the tracker if completion fails", async () => {
    const check = await startScheduledCheck(["bookstore"]);
    mocks.postQueued.mockImplementationOnce(acceptFirstTask);
    mocks.fetchQueued.mockResolvedValueOnce({
      status: "completed",
      items: [{ title: business.title, cid: business.cid, rank_absolute: 2 }],
    });

    await runWorkflow(check.id, "complete");

    expect(mocks.postQueued).toHaveBeenCalledOnce();
    const result = await repo.getCheck(check.projectId, check.id);
    expect(result?.status).toBe(LocalScanStatus.Partial);
    expect(result?.error).toMatch(/could not finish/);
    const [scan] = await repo.getScansForCheck(customer.projectId, check.id);
    const points = await repo.getPoints(scan.id);
    expect(points[0].rank).toBe(2);
    expect(points.map((p) => p.status)).not.toContain(LocalPointStatus.Pending);
  });

  it.each(["record-credit-skip", "complete"])(
    "distinguishes timed out, rejected and unaffordable points if %s fails",
    async (failedStep) => {
      // Four 5x5 grids fill the first batch. Only the fifth grid is refused.
      const { id, projectId, trackerId } = await startScheduledCheck(
        ["bookstore", "used books", "rare books", "comics", "textbooks"],
        5,
      );
      mocks.postQueued
        .mockImplementationOnce(acceptFirstTask)
        .mockRejectedValueOnce(
          new AppError("INSUFFICIENT_CREDITS", "Not enough credits"),
        );
      await runWorkflow(id, failedStep);

      const scans = await repo.getScansForCheck(projectId, id);
      const timedOutScan = await LocalSeoService.getScan(
        projectId,
        scans[0].id,
      );
      const creditScan = await LocalSeoService.getScan(projectId, scans[4].id);
      const creditError = "Not enough credits to finish this scheduled check.";
      const finalizedCheck = await repo.getCheck(projectId, id);
      expect(timedOutScan.points[0]?.error).toMatch(/did not finish in time/i);
      expect(timedOutScan.points[1]?.error).toMatch(
        /provider could not complete/i,
      );
      expect(timedOutScan.scan.error).toBeNull();
      expect(creditScan.points[0]?.error).toBe(creditError);
      expect(creditScan.scan.error).toBe(creditError);
      expect(finalizedCheck?.error).toBe(creditError);

      // Skip reason records only while scheduled, not after switching to manual.
      expect(
        (await repo.getTracker(projectId, trackerId))?.lastSkipReason,
      ).toBe(
        failedStep === "record-credit-skip" ? null : "insufficient_credits",
      );
      await LocalSeoService.updateSettings({
        projectId,
        trackerId,
        schedule: { interval: "manual" },
      });
      await recordScheduledSkipReason(
        projectId,
        trackerId,
        "insufficient_credits",
      );
      expect(
        (await repo.getTracker(projectId, trackerId))?.lastSkipReason,
      ).toBeNull();
    },
  );
});
