import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { postCloroRankCheckTasksOnHold } from "@/server/lib/cloro/metered";
import type { WorkflowStep } from "cloudflare:workers";
import type { RankCheckTaskInput } from "@/server/lib/dataforseo";
import { retryRankChecks } from "./rankCheckRetries";
import { runQueuedCheck, type CheckContext } from "./rankCheckPaths";

vi.mock("cloudflare:workers", () => ({ env: {} }));

const mocks = vi.hoisted(() => ({
  getSnapshotsForRun: vi.fn(),
  getBestPositionsForKeywords: vi.fn(),
  insertSnapshots: vi.fn(),
  upsertSnapshots: vi.fn(),
  updateRun: vi.fn(),
  deleteNotFoundSnapshots: vi.fn(),
  fetchRankCheckTaskResult: vi.fn(),
  fetchCloroRankCheckTaskResult: vi.fn(),
  postCloroRankCheckTasks: vi.fn<typeof postCloroRankCheckTasksOnHold>(),
  rankCheckTaskPost:
    vi.fn<(input: { tasks: RankCheckTaskInput[] }) => Promise<unknown>>(),
}));

vi.mock(
  "@/server/features/rank-tracking/repositories/RankTrackingRepository",
  () => ({ RankTrackingRepository: mocks }),
);
vi.mock("@/server/lib/cloro/metered", () => ({
  postCloroRankCheckTasksOnHold: mocks.postCloroRankCheckTasks,
}));
vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: () => ({
    serp: { rankCheckTaskPost: mocks.rankCheckTaskPost },
  }),
  fetchRankCheckTaskResult: mocks.fetchRankCheckTaskResult,
  MAX_TASKS_PER_POST: 100,
}));
vi.mock("@/server/lib/cloro/serp", () => ({
  fetchCloroRankCheckTaskResult: mocks.fetchCloroRankCheckTaskResult,
}));
vi.mock("@/server/workflows/pgStep", () => ({
  pgStep: (
    _step: unknown,
    _name: string,
    _config: unknown,
    fn: () => unknown,
  ) => fn(),
}));

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only sleep is reached; pgStep is mocked
const step = { sleep: vi.fn() } as unknown as WorkflowStep;

function checkContext(
  keywordIds: string[],
  devices: "desktop" | "both" = "desktop",
) {
  return {
    billingCustomer: {
      organizationId: "org",
      userId: "user",
      userEmail: "user@example.com",
    },
    keywords: keywordIds.map((id) => ({ id, keyword: `keyword ${id}` })),
    devices,
    serpDepth: 10,
    domain: "openseo.so",
    locationCode: 2840,
    languageCode: "en",
    runId: "run_1",
    providerFailures: new Map(),
  };
}

function snapshot(keywordId: string, position: number | null) {
  return { trackingKeywordId: keywordId, device: "desktop", position };
}

/** Each task_get answers with the next position. */
function queuedResults(...positions: Array<number | null>) {
  for (const position of positions) {
    mocks.fetchRankCheckTaskResult.mockImplementationOnce(
      async (task: RankCheckTaskInput) => ({
        status: "completed",
        result: { ...task, position, url: null, serpFeatures: [] },
      }),
    );
  }
}

function retry(
  ctx: CheckContext,
  readsEndAt = Infinity,
  firstReadStragglers: Array<RankCheckTaskInput & { taskId: string }> = [],
) {
  return retryRankChecks(
    step,
    ctx,
    "config_1",
    readsEndAt,
    firstReadStragglers,
  );
}

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  mocks.rankCheckTaskPost.mockImplementation(
    async ({ tasks }: { tasks: RankCheckTaskInput[] }) =>
      tasks.map((task) => ({ ...task, taskId: `task_${task.keywordId}` })),
  );
  mocks.fetchRankCheckTaskResult.mockImplementation(
    async (task: RankCheckTaskInput) => ({
      status: "completed",
      result: { ...task, position: null, url: null, serpFeatures: [] },
    }),
  );
  mocks.getBestPositionsForKeywords.mockResolvedValue([
    { trackingKeywordId: "kw_0", position: 1 },
    { trackingKeywordId: "kw_never", position: null },
  ]);
});

describe("retryRankChecks", () => {
  it("keeps the device of a confirmed upstream task failure", async () => {
    const ctx = checkContext(["kw_0"], "both");
    mocks.fetchRankCheckTaskResult
      .mockResolvedValueOnce({ status: "failed", upstreamFailure: true })
      .mockResolvedValueOnce({ status: "failed", upstreamFailure: false });
    await runQueuedCheck(step, ctx, Infinity);
    expect([...ctx.providerFailures.values()]).toEqual([
      { keywordId: "kw_0", device: "desktop" },
    ]);
  });

  it("reads a keyword its first read found only once", async () => {
    mocks.getSnapshotsForRun.mockResolvedValue([snapshot("kw_0", 5)]);

    await retry(checkContext(["kw_0"]));

    expect(mocks.rankCheckTaskPost).not.toHaveBeenCalled();
  });

  it("reads a miss once more when the keyword ranked before, keeping what that read finds", async () => {
    mocks.getSnapshotsForRun.mockResolvedValue([snapshot("kw_0", null)]);
    queuedResults(3);

    await retry(checkContext(["kw_0"]));

    expect(mocks.rankCheckTaskPost).toHaveBeenCalledTimes(1);
    expect(mocks.upsertSnapshots).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ trackingKeywordId: "kw_0", position: 3 }),
    ]);
    expect(mocks.deleteNotFoundSnapshots).not.toHaveBeenCalled();
  });

  it("doesn't read a miss again when the keyword never ranked", async () => {
    mocks.getSnapshotsForRun.mockResolvedValue([snapshot("kw_never", null)]);

    await retry(checkContext(["kw_never"]));

    expect(mocks.rankCheckTaskPost).not.toHaveBeenCalled();
    expect(mocks.deleteNotFoundSnapshots).not.toHaveBeenCalled();
  });

  it("reads a pair whose first read got no page, and saves its not found", async () => {
    mocks.getSnapshotsForRun.mockResolvedValue([]);

    await retry(checkContext(["kw_never"]));

    expect(mocks.rankCheckTaskPost).toHaveBeenCalledTimes(1);
    expect(mocks.upsertSnapshots).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({
        trackingKeywordId: "kw_never",
        position: null,
      }),
    ]);
  });

  it("keeps the not found of a keyword that ranked before once its second read misses too", async () => {
    mocks.getSnapshotsForRun.mockResolvedValue([snapshot("kw_0", null)]);

    await retry(checkContext(["kw_0"]));

    expect(mocks.rankCheckTaskPost).toHaveBeenCalledTimes(1);
    expect(mocks.deleteNotFoundSnapshots).not.toHaveBeenCalled();
  });

  it("reads a device's miss again when the keyword ranks on the other device", async () => {
    mocks.getSnapshotsForRun.mockResolvedValue([
      snapshot("kw_never", null),
      { ...snapshot("kw_never", 3), device: "mobile" },
    ]);

    await retry(checkContext(["kw_never"], "both"));

    expect(mocks.rankCheckTaskPost).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        tasks: [expect.objectContaining({ device: "desktop" })],
      }),
    );
  });

  it("starts no second read once the read window has passed, and drops the unconfirmed miss", async () => {
    mocks.getSnapshotsForRun.mockResolvedValue([snapshot("kw_0", null)]);

    await retry(checkContext(["kw_0"]), Date.now() - 1);

    expect(mocks.rankCheckTaskPost).not.toHaveBeenCalled();
    expect(mocks.deleteNotFoundSnapshots).toHaveBeenCalledExactlyOnceWith([
      { runId: "run_1", trackingKeywordId: "kw_0", device: "desktop" },
    ]);
  });

  it("gives a first-read straggler its second read once its task is collected", async () => {
    // kw_never's first read errored; kw_0's is still queued.
    mocks.getSnapshotsForRun.mockResolvedValue([]);
    const straggler = {
      keyword: "keyword kw_0",
      keywordId: "kw_0",
      device: "desktop" as const,
      taskId: "task_first_kw_0",
    };

    await retry(checkContext(["kw_0", "kw_never"]), Infinity, [straggler]);

    const posted = mocks.rankCheckTaskPost.mock.calls.map(([{ tasks }]) =>
      tasks.map((task) => task.keywordId),
    );
    expect(posted).toEqual([["kw_never"], ["kw_0"]]);
  });

  it("polls every task of a large read in each round, 25 a second", async () => {
    // Every first read errored, so each pair gets a second.
    mocks.getSnapshotsForRun.mockResolvedValue([]);
    vi.useFakeTimers();
    const startedAt = Date.now();

    const done = retry(
      checkContext(Array.from({ length: 600 }, (_, i) => `kw_${i + 1}`)),
    );
    await vi.runAllTimersAsync();
    await done;

    // 24 batches of 25, a second apart.
    expect(mocks.fetchRankCheckTaskResult).toHaveBeenCalledTimes(600);
    expect(Date.now() - startedAt).toBe(24_000);
    expect(vi.mocked(step.sleep).mock.calls).toEqual([
      ["read-2-wait-0", "4 minutes"],
    ]);
  });

  it("posts and polls Cloro tasks, updating the workflow ledger even if snapshot save later throws", async () => {
    mocks.getSnapshotsForRun.mockResolvedValue([]);
    const hold = {
      hold: {
        lockId: "lock_rc_1",
        featureId: "usage_credits" as const,
        estimatedCredits: 4,
        callIndexes: [0],
      },
      path: ["cloro", "v1", "async", "task", "batch"],
      creditFeature: "rank_tracking" as const,
    };
    mocks.postCloroRankCheckTasks.mockImplementation(
      async (_customer, { tasks }) => ({
        tasks: tasks.map((task) => ({
          ...task,
          taskId: `cloro_${task.keywordId}`,
          provider: "cloro" as const,
          holdLockId: hold.hold.lockId,
        })),
        hold,
      }),
    );
    mocks.fetchCloroRankCheckTaskResult
      .mockResolvedValueOnce({
        status: "completed",
        costUsd: 0.0012,
        result: {
          keywordId: "kw_0",
          keyword: "keyword kw_0",
          position: 4,
          url: "https://openseo.so/blog",
          serpFeatures: ["organic"],
        },
      })
      .mockResolvedValueOnce({
        status: "failed",
        message: "upstream failure",
        costUsd: 0,
      });
    mocks.upsertSnapshots.mockRejectedValueOnce(new Error("db write failed"));

    const cloroLedger = {
      openHolds: [],
      chargedByHold: {} as Record<string, number>,
    };
    await expect(
      retry({
        ...checkContext(["kw_0", "kw_never"]),
        serpProvider: "cloro" as const,
        cloroLedger,
      }),
    ).rejects.toThrow("db write failed");

    expect(mocks.rankCheckTaskPost).not.toHaveBeenCalled();
    expect(mocks.fetchRankCheckTaskResult).not.toHaveBeenCalled();
    expect(vi.mocked(step.sleep).mock.calls).toEqual([
      ["read-2-wait-0", "30 seconds"],
    ]);
    expect(cloroLedger).toEqual({
      openHolds: [hold],
      chargedByHold: { lock_rc_1: 0.0012 },
    });
  });

  const terms = [true, undefined] as const;
  it.each(terms)("bills after a save failure (%s)", async (confirmed) => {
    const hold = {
      hold: {
        lockId: "lock_first_1",
        featureId: "usage_credits" as const,
        estimatedCredits: 4,
        callIndexes: [0],
      },
      path: ["cloro", "v1", "async", "task", "batch"],
      creditFeature: "rank_tracking" as const,
    };
    mocks.postCloroRankCheckTasks.mockResolvedValue({
      tasks: [
        {
          keyword: "keyword kw_0",
          keywordId: "kw_0",
          device: "desktop",
          taskId: "cloro_first_0",
          provider: "cloro",
          confirmedChargesOnly: confirmed,
          holdLockId: hold.hold.lockId,
        },
        {
          keyword: "keyword kw_1",
          keywordId: "kw_1",
          device: "desktop",
          taskId: "cloro_first_1",
          provider: "cloro",
          confirmedChargesOnly: confirmed,
          holdLockId: hold.hold.lockId,
        },
      ],
      hold,
    });
    // Round 0: kw_0 completes, kw_1 stays pending. Round 1: kw_1 completes.
    mocks.fetchCloroRankCheckTaskResult
      .mockResolvedValueOnce({
        status: "completed",
        costUsd: 0.0012,
        result: {
          keywordId: "kw_0",
          keyword: "keyword kw_0",
          position: 3,
          url: "https://openseo.so",
          serpFeatures: ["organic"],
        },
      })
      .mockResolvedValueOnce({ status: "pending" })
      .mockResolvedValueOnce({
        status: "completed",
        costUsd: 0,
        legacyQuoteUsd: 0.0012,
        result: {
          keywordId: "kw_1",
          keyword: "keyword kw_1",
          position: 5,
          url: "https://openseo.so/docs",
          serpFeatures: ["organic"],
        },
      });
    mocks.insertSnapshots.mockRejectedValueOnce(
      new Error("first-read db down"),
    );
    mocks.getSnapshotsForRun.mockResolvedValue([]);

    const cloroLedger = {
      openHolds: [],
      chargedByHold: {} as Record<string, number>,
    };
    await expect(
      runQueuedCheck(
        step,
        {
          ...checkContext(["kw_0", "kw_1"]),
          serpProvider: "cloro",
          cloroLedger,
        },
        Date.now() + 60_000,
      ),
    ).rejects.toThrow("first-read db down");

    expect(cloroLedger.openHolds).toEqual([hold]);
    expect(cloroLedger.chargedByHold.lock_first_1).toBeCloseTo(
      confirmed ? 0.0012 : 0.0024,
      10,
    );
  });
});
