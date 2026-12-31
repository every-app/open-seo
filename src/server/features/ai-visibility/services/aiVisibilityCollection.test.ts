/* eslint-disable max-lines -- every way a run collects answers, on one set of provider fakes */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aiObservations, aiRuns, projectCompetitors } from "@/db/schema";
import { DataforseoChargedTaskError } from "@/server/lib/dataforseo/envelope";
import { AppError } from "@/server/lib/errors";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import {
  collectAiLiveBatch as collectLiveSteps,
  collectAiRound,
  collectLateAiAnswers,
  postAiBatch,
  prepareAiRun,
} from "./aiVisibilityCollection";
import { finalizeAiRun } from "./aiVisibilityRunOutcome";
import { loadAiAnswer } from "./aiVisibilityResults";
import { configuration, customer } from "./aiVisibilityTestFixtures";

const { testDb, dataforseo } = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } = await import("../aiVisibilityTestDb");
  return {
    testDb: await createAiVisibilityTestDb(),
    dataforseo: {
      trackingTaskPost: vi.fn(),
      trackingLiveBatch: vi.fn(),
      fetchTaskResult: vi.fn(),
      llmResponse: vi.fn(),
    },
  };
});
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("cloudflare:workflows", () => ({
  NonRetryableError: class extends Error {},
}));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: async () => false,
}));
vi.mock("@/server/lib/dataforseo", () => ({
  MAX_TASKS_PER_POST: 100,
  createDataforseoClient: () => ({
    aiSearch: {
      trackingTaskPost: dataforseo.trackingTaskPost,
      trackingLiveBatch: dataforseo.trackingLiveBatch,
      llmResponse: dataforseo.llmResponse,
    },
  }),
  fetchAiTrackingTaskResult: dataforseo.fetchTaskResult,
}));
vi.mock("@/server/lib/dataforseo/llm-models", () => ({
  resolveLatestLlmModelName: async () => "claude-sonnet-5",
}));

const collectAiLiveBatch = collectLiveSteps.bind(null, (_attempt, run) =>
  run(),
);
const runId = "run";
const market = { locationCode: 2840, languageCode: "en" };
const tasks = [
  { tag: "answer-0", prompt: "Which SEO tools?" },
  { tag: "answer-1", prompt: "Best rank tracker?" },
];
const liveTasks = tasks.map((task) => ({
  ...task,
  engine: "chatgpt" as const,
}));
const pendingTask = {
  tag: "answer-0",
  taskId: "task",
  costUsd: 0.002,
  engine: "chatgpt",
  attempts: 1,
} as const;
const liveAnswer = {
  status: "fulfilled",
  value: { status: "completed", result: { markdown: "OpenSEO", sources: [] } },
} as const;
const providerFailure = {
  status: "failed",
  message: "Internal Server Error.",
  code: "UPSTREAM_UNAVAILABLE",
  retryable: true,
} as const;

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(async () => {
  await testDb.seedProject();
  await testDb.db.insert(projectCompetitors).values({
    id: "competitor",
    projectId: "project",
    domain: "ahrefs.com",
    name: "Ahrefs",
    updatedBy: "user",
  });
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
      trigger: "manual",
      status: "running",
      ...market,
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

it("uses the check's patterns for both the score and the highlights", async () => {
  await repo.updateRun(runId, {
    brandPatterns: [String.raw`(?<!North\s+)\bOpenSEO\b`, "Open Tools"],
  });
  const markdown =
    "North *OpenSEO* or North&nbsp;OpenSEO vs Open Tools and OpenSEO";
  dataforseo.fetchTaskResult.mockResolvedValueOnce({
    status: "completed",
    result: { markdown, sources: [] },
  });
  await collectAiRound(runId, [pendingTask], true);

  const observationId = pendingTask.tag;
  const evidence = await repo.getEvidence([observationId]);
  expect(evidence.matches.find((match) => match.own)?.firstMention).toBe(
    markdown.indexOf("Open Tools"),
  );
  const answer = await loadAiAnswer({ projectId: "project", observationId });
  expect(
    answer.mentions[0].spans.map(({ start, end }) =>
      answer.answerText?.slice(start, end),
    ),
  ).toEqual(["Open Tools", "OpenSEO"]);
});

describe("AI answer collection", () => {
  it("gives each self-hosted Cloro answer its own live step", async () => {
    const plan = await prepareAiRun(runId, "cloro");
    if (!plan.live) throw new Error("Expected a live run");
    expect(plan.batches.map((batch) => batch.length)).toEqual([1, 1]);
  });

  it("saves an answer with its citations and each brand's mention and citation", async () => {
    dataforseo.fetchTaskResult.mockResolvedValue({
      status: "completed",
      result: {
        markdown:
          "Try **Ahrefs** or OpenSEO [1](https://openseo.so/pricing?utm_source=chatgpt)",
        sources: [
          {
            url: "https://openseo.so/pricing?utm_source=chatgpt",
            title: "Pricing",
          },
        ],
      },
    });

    const round = await collectAiRound(runId, [pendingTask], true);

    expect(round).toEqual({ pending: [], retry: [] });
    expect(await repo.getObservation("answer-0")).toMatchObject({
      status: "completed",
    });
    const evidence = await repo.getEvidence(["answer-0"]);
    expect(evidence.sources).toMatchObject([
      { url: "https://openseo.so/pricing", domain: "openseo.so", position: 1 },
    ]);
    expect(evidence.matches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          domain: "openseo.so",
          own: true,
          mentioned: true,
          cited: true,
          firstMention: 14,
        }),
        expect.objectContaining({
          domain: "ahrefs.com",
          own: false,
          mentioned: true,
          cited: false,
          firstMention: 4,
        }),
      ]),
    );
    // A retried step skips the answer an earlier attempt already saved.
    await collectAiRound(runId, [pendingTask], true);
    expect(dataforseo.fetchTaskResult).toHaveBeenCalledTimes(1);
  });

  it("fails the answers DataForSEO did not accept and collects the rest", async () => {
    dataforseo.trackingTaskPost.mockResolvedValue({
      tasks: [{ tag: "answer-0", taskId: "task", costUsd: 0.002 }],
      hold: null,
    });

    const { pending } = await postAiBatch(runId, customer, market, {
      engine: "chatgpt",
      tasks,
    });

    expect(pending).toEqual([pendingTask]);
    expect(await repo.getObservation("answer-1")).toMatchObject({
      status: "failed",
    });
  });

  it("queues a run over 100 answers, and reads its prompts when it posts them", async () => {
    const [{ promptId }] = await repo.getObservations([runId]);
    const config = await repo.getConfiguration("project");
    if (!config) throw new Error("Expected saved configuration");
    const prompts = Array.from({ length: 99 }, (_, i) => ({
      ...config.prompts[0],
      id: `prompt-${i}`,
      text: `Question ${i}?`,
    }));
    await repo.saveConfiguration({ ...config, prompts });
    const add = (id: string, prompt: string) =>
      testDb.db.insert(aiObservations).values({
        id,
        runId,
        promptId: prompt,
        engine: "gemini",
        branded: false,
      });
    for (const prompt of prompts.slice(1))
      await add(`more-${prompt.id}`, prompt.id);
    expect(await prepareAiRun(runId)).toMatchObject({ live: true });
    await add("one-more", promptId);

    const plan = await prepareAiRun(runId);
    if (plan.live) throw new Error("Expected a queued run");
    // A step can return 1 MiB, which 4,000 prompts would pass.
    expect(JSON.stringify(plan)).not.toContain("Question");
    dataforseo.trackingTaskPost.mockResolvedValue({ tasks: [], hold: null });
    for (const batch of plan.batches)
      await postAiBatch(runId, customer, market, batch);

    expect(JSON.stringify(dataforseo.trackingTaskPost.mock.calls)).toContain(
      "Question 98?",
    );
    expect(await repo.listPendingObservationIds(runId)).toEqual([]);
  });

  it("counts the attempt of an answer posted again, so its retries stop after three attempts", async () => {
    dataforseo.trackingTaskPost.mockResolvedValue({
      tasks: [{ tag: "answer-0", taskId: "task", costUsd: 0.002 }],
      hold: null,
    });

    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const post = postAiBatch(runId, customer, market, {
      engine: "chatgpt",
      tasks: [{ tag: "answer-0", prompt: "Which SEO tools?", attempts: 2 }],
    });

    await vi.runAllTimersAsync();
    const { pending } = await post;
    expect(pending).toEqual([{ ...pendingTask, attempts: 3 }]);
  });

  it("never buys a paid DataForSEO task again and retries the free failure", async () => {
    dataforseo.fetchTaskResult.mockResolvedValue(providerFailure);

    const round = await collectAiRound(
      runId,
      [
        pendingTask,
        {
          ...pendingTask,
          tag: "answer-1",
          costUsd: 0,
        },
      ],
      true,
    );

    expect(round.retry).toEqual([
      {
        engine: "chatgpt",
        tasks: [{ tag: "answer-1", attempts: 1 }],
      },
    ]);
    expect(await repo.getObservation("answer-0")).toMatchObject({
      status: "failed",
      error: "UPSTREAM_UNAVAILABLE",
    });
  });

  it("saves each model answer without waiting for slower calls", async () => {
    dataforseo.llmResponse.mockImplementation(
      ({ userPrompt }: { userPrompt: string }) =>
        userPrompt === "Best rank tracker?"
          ? new Promise(() => {})
          : Promise.resolve({ items: [] }),
    );

    void collectAiLiveBatch(runId, customer, market, {
      engine: "claude",
      tasks,
    });

    await vi.waitFor(async () =>
      expect(await repo.getObservation("answer-0")).toMatchObject({
        status: "completed",
      }),
    );
    expect(await repo.getObservation("answer-1")).toMatchObject({
      status: "pending",
    });
  });

  it("saves model answers with their cited pages and fails the calls that error", async () => {
    dataforseo.llmResponse.mockImplementation(
      async ({ userPrompt }: { userPrompt: string }) => {
        if (userPrompt === "Best rank tracker?") throw new Error("Timed out");
        return {
          items: [
            {
              type: "message",
              sections: [
                {
                  text: "Try OpenSEO.",
                  annotations: [
                    { url: "https://openseo.so/", title: "OpenSEO" },
                  ],
                },
              ],
            },
          ],
        };
      },
    );

    await collectAiLiveBatch(runId, customer, market, {
      engine: "claude",
      tasks,
    });

    expect(dataforseo.llmResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        modelSlug: "claude",
        webSearch: true,
        webSearchCountryCode: "US",
      }),
    );
    expect(await repo.getObservation("answer-0")).toMatchObject({
      status: "completed",
      answerMarkdown: "Try OpenSEO.",
    });
    expect((await repo.getEvidence(["answer-0"])).sources).toMatchObject([
      { url: "https://openseo.so/", domain: "openseo.so" },
    ]);
    expect(await repo.getObservation("answer-1")).toMatchObject({
      status: "failed",
      error: "INTERNAL_ERROR",
    });
  });

  // oxlint-disable-next-line unicorn/consistent-function-scoping -- existing nested helper
  const modelFailure = (costUsd: number) =>
    new DataforseoChargedTaskError(
      "Internal Server Error.",
      { path: [], costUsd },
      false,
      "UPSTREAM_UNAVAILABLE",
    );
  it.each([
    [
      "HTTP 502",
      new AppError("UPSTREAM_UNAVAILABLE", "DataForSEO HTTP 502", {
        provider: "dataforseo",
        providerStatus: "502",
      }),
      3,
    ],
    ["uncharged task", modelFailure(0), 3],
    ["charged task", modelFailure(0.002), 1],
  ] as const)("handles a model %s failure", async (_name, error, attempts) => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    dataforseo.llmResponse.mockRejectedValue(error);

    const collecting = collectAiLiveBatch(runId, customer, market, {
      engine: "claude",
      tasks: [tasks[0]],
    });
    await vi.runAllTimersAsync();
    await collecting;

    expect(dataforseo.llmResponse).toHaveBeenCalledTimes(attempts);
    expect(await repo.getObservation("answer-0")).toMatchObject({
      status: "failed",
      error: "UPSTREAM_UNAVAILABLE",
    });
  });

  it("sends Claude to the model API, not the live scraper, on a manual run", async () => {
    const [{ promptId }] = await repo.getObservations([runId]);
    await testDb.db.insert(aiObservations).values({
      id: "answer-claude",
      runId,
      promptId,
      engine: "claude",
      branded: false,
    });

    const plan = await prepareAiRun(runId);

    expect(plan.modelBatches).toMatchObject([
      { engine: "claude", tasks: [{ tag: "answer-claude" }] },
    ]);
    expect(plan.batches.flat()).not.toContainEqual(
      expect.objectContaining({ engine: "claude" }),
    );
  });

  it("collects a manual run live, saving answers and failing rejected calls", async () => {
    expect(await prepareAiRun(runId)).toMatchObject({ live: true });
    dataforseo.trackingLiveBatch.mockResolvedValue([
      liveAnswer,
      { status: "rejected", reason: new Error("Timed out") },
    ]);

    await collectAiLiveBatch(runId, customer, market, liveTasks);

    expect(await repo.getObservation("answer-0")).toMatchObject({
      status: "completed",
    });
    expect(await repo.getObservation("answer-1")).toMatchObject({
      status: "failed",
      error: "INTERNAL_ERROR",
    });
    expect(dataforseo.trackingLiveBatch).toHaveBeenCalledOnce();
  });

  it("asks a live answer again when DataForSEO's backend fails it, up to 3 attempts", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const failed = { status: "fulfilled", value: providerFailure };
    dataforseo.trackingLiveBatch
      .mockResolvedValueOnce([failed, failed])
      .mockResolvedValueOnce([liveAnswer, failed])
      .mockResolvedValueOnce([failed]);

    const collecting = collectAiLiveBatch(runId, customer, market, liveTasks);
    await vi.runAllTimersAsync();
    await collecting;

    expect(dataforseo.trackingLiveBatch).toHaveBeenCalledTimes(3);
    expect(await repo.getObservation("answer-0")).toMatchObject({
      status: "completed",
    });
    expect(await repo.getObservation("answer-1")).toMatchObject({
      status: "failed",
      error: "UPSTREAM_UNAVAILABLE",
    });
  });

  it("saves the rest of a paid live batch when one answer cannot be saved", async () => {
    dataforseo.trackingLiveBatch.mockResolvedValue([liveAnswer, liveAnswer]);
    vi.spyOn(repo, "persistAnswer").mockRejectedValueOnce(new Error("D1"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await collectAiLiveBatch(runId, customer, market, liveTasks);

    expect(await repo.getObservation("answer-0")).toMatchObject({
      status: "pending",
    });
    expect(await repo.getObservation("answer-1")).toMatchObject({
      status: "completed",
    });
  });

  it("fills in an answer that arrives after the run finished, and clears the notice", async () => {
    dataforseo.fetchTaskResult.mockResolvedValue(liveAnswer.value);
    await collectAiRound(runId, [pendingTask], true);
    await finalizeAiRun(runId);

    const late = { ...pendingTask, tag: "answer-1" };
    expect(await collectLateAiAnswers(runId, [late])).toEqual({ pending: [] });

    expect(await repo.getObservation("answer-1")).toMatchObject({
      status: "completed",
      error: null,
    });
    expect(await repo.getRunInternal(runId)).toMatchObject({
      status: "completed",
    });
    expect((await repo.getTracker("project"))?.lastSkipReason).toBeNull();
  });
});

describe("AI answer collection across credit balances", () => {
  it("splits a queued batch where the monthly credits run out", async () => {
    const [{ promptId }] = await repo.getObservations([runId]);
    await testDb.db.update(aiRuns).set({ trigger: "scheduled" });
    const config = await repo.getConfiguration("project");
    if (!config) throw new Error("Expected saved configuration");
    const prompts = Array.from({ length: 98 }, (_, i) => ({
      ...config.prompts[0],
      id: `prompt-${i}`,
      text: `Question ${i}?`,
    }));
    await repo.saveConfiguration({ ...config, prompts });
    for (const { id } of prompts)
      await testDb.db.insert(aiObservations).values({
        id: `more-${id}`,
        runId,
        promptId: id,
        engine: "chatgpt",
        branded: false,
      });
    await testDb.db.insert(aiObservations).values({
      id: "gemini",
      runId,
      promptId,
      engine: "gemini",
      branded: false,
    });
    const sizes = async (balances: number[]) => {
      const plan = await prepareAiRun(runId, "cloro", balances);
      return plan.live ? [] : plan.batches.map((batch) => batch.tasks.length);
    };

    // 100 ChatGPT answers cost 199 credits.
    expect(await sizes([500, 0])).toEqual([100, 1]);
    expect(await sizes([180, 180])).toEqual([90, 10, 1]);
  });
});
