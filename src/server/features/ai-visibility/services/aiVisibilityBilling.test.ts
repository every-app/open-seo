import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChargeAt } from "@/server/billing/searchCharges";
import { aiObservations } from "@/db/schema";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import { settleAiRun, type AiPostedHold } from "./aiVisibilityBilling";
import { collectAiRound, collectLateAiAnswers } from "./aiVisibilityCollection";
import { configuration, customer } from "./aiVisibilityTestFixtures";

const { testDb, settleUsageCredits } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } = await import("../aiVisibilityTestDb");
  return {
    testDb: await createAiVisibilityTestDb(),
    settleUsageCredits: vi.fn<(args: unknown) => void>(),
  };
});
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("cloudflare:workflows", () => ({ NonRetryableError: Error }));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));
vi.mock("@/server/billing/subscription", () => ({ settleUsageCredits }));
vi.mock("@/server/lib/provider-access", () => ({
  getCloroFetch: async () => fetch,
}));

beforeEach(async () => {
  await testDb.seedProject();
  const rows = configuration({
    engines: ["chatgpt"],
    prompts: [{ text: "Which SEO tools?" }, { text: "Best rank tracker?" }],
  });
  await repo.saveConfiguration(rows);
  await repo.createRun(
    {
      id: "run",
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
      runId: "run",
      promptId: prompt.id,
      engine: "chatgpt",
      branded: false,
    })),
  );
});

function completedReceipt(id: string, creditsCharged?: number) {
  return Response.json({
    task: { id, status: "COMPLETED" },
    credits: { creditsToCharge: 5, creditsCharged },
    response: { text: "New text" },
  });
}

it("keeps a saved answer's receipt through failed cost reads without rewriting the answer", async () => {
  await testDb.db
    .update(aiObservations)
    .set({ status: "completed", answerMarkdown: "Saved" })
    .where(eq(aiObservations.runId, "run"));
  const request = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new Error("Connection interrupted"))
    .mockResolvedValueOnce(completedReceipt("later"))
    .mockResolvedValueOnce(
      Response.json({ task: { id: "earlier", status: "PROCESSING" } }),
    )
    .mockResolvedValueOnce(completedReceipt("earlier", 4));
  vi.stubGlobal("fetch", request);
  const saved = {
    provider: "cloro",
    engine: "chatgpt",
    prompt: "Which SEO tools?",
    costUsd: 0.00155,
    attempts: 1,
  } as const;
  const earlier = { ...saved, tag: "answer-0", taskId: "earlier" };
  const round = await collectAiRound(
    "run",
    [
      earlier,
      {
        ...saved,
        tag: "answer-1",
        taskId: "later",
        confirmedChargesOnly: true,
      },
    ],
    true,
  );
  expect(round).toEqual({
    pending: [earlier],
    retry: [],
    taskCosts: { later: 0 },
  });
  const late = await collectLateAiAnswers("run", round.pending);
  expect(late.pending).toEqual([earlier]);
  expect(await collectLateAiAnswers("run", late.pending)).toEqual({
    pending: [],
    taskCosts: { earlier: 0.00124 },
  });
  expect((await repo.getObservation("answer-0"))?.answerMarkdown).toBe("Saved");
});

describe("settleAiRun", () => {
  it("passes through submission and terminal charges without requiring saved answers", async () => {
    const hold = {
      lockId: "lock",
      featureId: "usage_credits",
      estimatedCredits: 5,
    } as const;
    const dfs = {
      hold: { ...hold, callIndexes: [0] },
      path: ["task_post"],
      postedCostUsd: 0.003,
      provider: "dataforseo" as const,
      creditFeature: "ai_prompt_responses" as const,
      chargeAt: ChargeAt.Submission,
      tasks: [{ tag: "answer-0", taskId: "missing", costUsd: 0.002 }],
    };
    const cloro = {
      hold: { ...hold, lockId: "cloro", callIndexes: [0] },
      creditFeature: "ai_prompt_responses" as const,
      path: ["cloro"],
      postedCostUsd: 0,
      provider: "cloro" as const,
      chargeAt: ChargeAt.Completion,
      tasks: [
        { tag: "answer-1", taskId: "first", costUsd: 0.01 },
        { tag: "answer-1", taskId: "retry", costUsd: 0.01 },
        { tag: "answer-0", taskId: "uncollected", costUsd: 0.01 },
      ],
    };
    await settleAiRun("run", customer, [dfs, cloro], {
      first: 0,
      retry: 0.001,
    });
    expect(settleUsageCredits.mock.calls.map(([args]) => args)).toMatchObject([
      { provider: "dataforseo", hold: dfs.hold, costs: [{ costUsd: 0.003 }] },
      { provider: "cloro", hold: cloro.hold, costs: [{ costUsd: 0.001 }] },
    ]);
  });

  it("honors delivery-based billing on holds checkpointed before the change", async () => {
    await testDb.db
      .update(aiObservations)
      .set({ status: "completed" })
      .where(eq(aiObservations.id, "answer-0"));
    const hold = { lockId: "lock", featureId: "usage_credits" } as const;
    const previous = {
      provider: "dataforseo",
      creditFeature: "ai_prompt_responses",
      chargeAt: ChargeAt.Submission,
    } as const;
    const holds = [
      {
        ...previous,
        hold: { ...hold, estimatedCredits: 2, callIndexes: [0] },
        path: ["task_post"],
        tasks: [
          // DataForSEO's backend failed it, so it was posted again below.
          { tag: "answer-0", taskId: "first", costUsd: 0.001 },
          // Never arrives.
          { tag: "answer-1", taskId: "missing", costUsd: 0.001 },
        ],
      },
      {
        ...previous,
        hold: { ...hold, estimatedCredits: 1, callIndexes: [0] },
        path: ["task_post"],
        tasks: [{ tag: "answer-0", taskId: "second", costUsd: 0.002 }],
      },
    ] satisfies AiPostedHold[];

    await settleAiRun("run", customer, holds);

    expect(settleUsageCredits.mock.calls.map(([args]) => args)).toMatchObject([
      { hold: holds[0].hold, costs: [] },
      { hold: holds[1].hold, costs: [{ costUsd: 0.002 }] },
    ]);
  });
});
