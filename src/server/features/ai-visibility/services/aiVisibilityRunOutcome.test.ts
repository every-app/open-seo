import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { aiObservations } from "@/db/schema";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import { AI_ANSWER_FAILURES } from "./aiVisibilityErrors";
import { finalizeAiRun, recordAiRunOutcome } from "./aiVisibilityRunOutcome";
import { getRun } from "./aiVisibilityRuns";
import { configuration } from "./aiVisibilityTestFixtures";

const { testDb } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } = await import("../aiVisibilityTestDb");
  return { testDb: await createAiVisibilityTestDb() };
});
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));

const runId = "run";

beforeEach(async () => {
  await testDb.seedProject();
  const rows = configuration({
    engines: ["chatgpt"],
    prompts: [{ text: "Which SEO tools?" }, { text: "Best rank tracker?" }],
  });
  await repo.saveConfiguration(rows);
  await repo.createRun(
    {
      id: runId,
      trackerId: rows.tracker.id,
      projectId: "project",
      trigger: "scheduled",
      status: "running",
      locationCode: 2840,
      languageCode: "en",
      createdAt: "2026-09-05T12:00:00.000Z",
    },
    rows.prompts.map((prompt, index) => ({
      id: `answer-${index}`,
      runId,
      promptId: prompt.id,
      engine: "chatgpt",
      branded: false,
    })),
  );
});

describe("AI run outcome", () => {
  it.each([
    [
      "UPSTREAM_UNAVAILABLE",
      "UPSTREAM_UNAVAILABLE",
      "We couldn't update your AI visibility.",
      "Our data provider",
    ],
    [
      "UPSTREAM_UNAVAILABLE",
      null,
      "We couldn't collect 1 of 2 answers.",
      "Our data provider",
    ],
    [
      "UPSTREAM_UNAVAILABLE",
      "INTERNAL_ERROR",
      "We couldn't finish your last check.",
      "couldn't return 1 answer.",
    ],
    [
      "RATE_LIMITED",
      null,
      "We couldn't collect 1 of 2 answers.",
      "request limit",
    ],
    [
      "INTERNAL_ERROR",
      null,
      "We couldn't collect 1 of 2 answers.",
      "We exclude missing answers",
    ],
  ] as const)(
    "explains %s and %s without treating a completed empty result as a failure",
    async (first, second, title, detail) => {
      await repo.failPendingObservations(runId, first, ["answer-0"]);
      if (second)
        await repo.failPendingObservations(runId, second, ["answer-1"]);
      else
        await testDb.db
          .update(aiObservations)
          .set({ status: "completed" })
          .where(eq(aiObservations.id, "answer-1"));
      await finalizeAiRun(runId);
      const run = await getRun({ runId, projectId: "project" });
      expect(run.failureNotice?.title).toBe(title);
      expect(run.failureNotice?.detail).toContain(detail);
      if (first !== "UPSTREAM_UNAVAILABLE")
        expect(run.failureNotice?.detail).not.toContain("provider");
    },
  );
  it("fails answers that never arrived and finishes the run as partial", async () => {
    await testDb.db
      .update(aiObservations)
      .set({ status: "completed" })
      .where(eq(aiObservations.id, "answer-0"));

    await finalizeAiRun(runId);

    expect(await repo.getRunInternal(runId)).toMatchObject({
      status: "partial",
    });
    expect(await repo.getObservation("answer-1")).toMatchObject({
      status: "failed",
      error: AI_ANSWER_FAILURES.notArrived,
    });
    expect((await repo.getTracker("project"))?.lastSkipReason).toBeNull();
    const { failureNotice } = await getRun({ runId, projectId: "project" });
    expect(failureNotice?.title).toBe("1 answer hasn't arrived yet.");
    expect(failureNotice?.detail).toContain("can use credits");
    await repo.updateTracker((await repo.getTracker("project")).id, {
      lastSkipReason: "INSUFFICIENT_CREDITS",
    });
    await testDb.db
      .update(aiObservations)
      .set({ status: "completed", error: null })
      .where(eq(aiObservations.id, "answer-1"));
    await recordAiRunOutcome(runId);
    expect(
      (await getRun({ runId, projectId: "project" })).failureNotice,
    ).toBeNull();
    expect((await repo.getTracker("project"))?.lastSkipReason).toBe(
      "INSUFFICIENT_CREDITS",
    );
  });
});
