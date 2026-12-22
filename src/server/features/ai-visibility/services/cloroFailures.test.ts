import { beforeEach, afterEach, expect, it, vi } from "vitest";
import {
  collectAiLiveBatch as collectLiveSteps,
  collectAiRound,
  postAiBatch,
} from "./aiVisibilityCollection";
import { customer } from "./aiVisibilityTestFixtures";
const { cloroFetch, dataforseoFetch, persistAnswer } = vi.hoisted(() => ({
  cloroFetch: vi.fn<typeof fetch>(),
  dataforseoFetch: vi.fn<typeof fetch>(),
  persistAnswer: vi.fn<(row: { observationId: string }) => void>(),
}));
vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("cloudflare:workflows", () => ({
  NonRetryableError: class extends Error {},
}));
vi.mock("@/server/lib/provider-access", () => ({
  getCloroFetch: async () => cloroFetch,
  getDataforseoFetch: async () => dataforseoFetch,
}));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: async () => false,
}));
vi.mock("../repositories/AiVisibilityRepository", () => ({
  AiVisibilityRepository: {
    persistAnswer,
    getRunInternal: async () => ({ projectId: "project" }),
    getProject: async () => ({ domain: "example.com", name: "Example" }),
    listCompetitors: async () => [],
    listPendingObservationIds: async () => ["answer-0", "answer-1"],
    failPendingObservations: async () => {},
  },
}));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
});
const collectAiLiveBatch = collectLiveSteps.bind(null, (_attempt, run) =>
  run(),
);
const runId = "run";
const dataforseoMarket = { locationCode: 2840, languageCode: "en" };
const market = {
  ...dataforseoMarket,
  provider: "cloro",
} as const;
const pendingTask = {
  engine: "chatgpt",
  tag: "answer-0",
  prompt: "Which SEO tools?",
  attempts: 1,
  taskId: "private-receipt",
  provider: "cloro",
  costUsd: 0,
} as const;
const tasks = [pendingTask, { ...pendingTask, tag: "answer-1" }];
const liveTasks = tasks.map(({ tag, engine, prompt }) => ({
  tag,
  engine,
  prompt,
}));

it("keeps an unreadable poll pending without reporting a terminal failure", async () => {
  const warn = vi.spyOn(console, "warn");
  cloroFetch.mockResolvedValueOnce(Response.json({}));
  const round = await collectAiRound(runId, [pendingTask], true);
  expect(round.pending).toEqual([pendingTask]);
  expect(warn).toHaveBeenCalledWith(
    "cloro.ai-visibility.poll-failed",
    expect.objectContaining({
      runId,
      kind: "invalid_response",
      observationId: "answer-0",
    }),
  );
  expect(warn).not.toHaveBeenCalledWith(
    "cloro.ai-visibility.answer-failed",
    expect.anything(),
  );
});

it("identifies rejected entries at submission", async () => {
  const warn = vi.spyOn(console, "warn");
  cloroFetch.mockResolvedValueOnce(
    Response.json({
      success: true,
      results: [
        { index: 0, success: false, error: { code: "UPSTREAM_ERROR" } },
      ],
    }),
  );
  const posting = postAiBatch(runId, customer, market, {
    engine: "chatgpt",
    tasks: [{ ...pendingTask, attempts: 2 }],
  });
  await vi.runAllTimersAsync();
  await posting;
  expect(warn).toHaveBeenCalledWith(
    "cloro.ai-visibility.answer-failed",
    expect.objectContaining({
      runId,
      stage: "post",
      kind: "rejected",
      observationId: "answer-0",
      providerCode: "UPSTREAM_ERROR",
    }),
  );
});

it("distinguishes failed Cloro tasks from unreadable answers without logging receipts or response text", async () => {
  const warn = vi.spyOn(console, "warn");
  cloroFetch
    .mockResolvedValueOnce(
      Response.json({
        task: { id: "private-receipt", status: "FAILED" },
        response: {
          error: { code: "UPSTREAM_ERROR", message: "private-message" },
        },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        task: { id: "private-receipt", status: "COMPLETED" },
        response: {},
      }),
    );
  await collectAiRound(runId, tasks, false);
  const event = "cloro.ai-visibility.answer-failed";
  expect(warn).toHaveBeenCalledWith(
    event,
    expect.objectContaining({
      runId,
      engine: "chatgpt",
      stage: "read",
      observationId: "answer-0",
      kind: "task_failed",
      providerCode: "UPSTREAM_ERROR",
      code: "UPSTREAM_UNAVAILABLE",
    }),
  );
  expect(warn).toHaveBeenCalledWith(
    event,
    expect.objectContaining({
      observationId: "answer-1",
      kind: "invalid_response",
      code: "INTERNAL_ERROR",
    }),
  );
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(
    /private-|Which SEO tools/,
  );
});

it("correlates a live Cloro HTTP failure without logging unknown provider codes", async () => {
  const warn = vi.spyOn(console, "warn");
  for (let i = 0; i < 3; i++)
    cloroFetch.mockResolvedValueOnce(
      Response.json(
        { error: { code: "PRIVATE", message: "sensitive" } },
        { status: 524 },
      ),
    );

  const checkpoints: number[] = [];
  const collecting = collectLiveSteps(
    (attempt, run) => {
      checkpoints.push(attempt);
      return run();
    },
    runId,
    customer,
    market,
    [liveTasks[0]],
  );
  await vi.runAllTimersAsync();
  await collecting;

  expect(checkpoints).toEqual([1, 2, 3]);
  expect(cloroFetch).toHaveBeenCalledTimes(3);
  expect(warn).toHaveBeenCalledWith(
    "cloro.ai-visibility.answer-failed",
    expect.objectContaining({
      runId,
      stage: "live",
      kind: "http",
      httpStatus: 524,
      engine: "chatgpt",
      observationId: "answer-0",
    }),
  );
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(/PRIVATE|sensitive/);
});

it("keeps charged Cloro failures and unreadable results out of paid retries", async () => {
  for (const status of ["FAILED", "COMPLETED"])
    cloroFetch.mockResolvedValueOnce(
      Response.json({
        task: { id: "private-receipt", status },
        credits: { creditsCharged: 4 },
        response: { error: { code: "UPSTREAM_ERROR" } },
      }),
    );
  const result = await collectAiRound(
    runId,
    [pendingTask, { ...tasks[1], taskId: "other" }],
    true,
  );
  expect(result.retry).toEqual([]);
  expect(result.taskCosts).toEqual({
    "private-receipt": 0.00124,
    other: 0.00124,
  });
});

it("reposts only confirmed upstream failures within the answer budget", async () => {
  const failed = {
    task: { id: "private", status: "FAILED" },
    response: { error: { code: "INTERNAL_SERVER_ERROR" } },
  };
  cloroFetch
    .mockResolvedValueOnce(Response.json(failed))
    .mockResolvedValueOnce(Response.json(failed));
  const round = await collectAiRound(
    runId,
    [pendingTask, { ...tasks[1], attempts: 3 }],
    true,
  );
  expect(round.retry).toEqual([
    {
      engine: "chatgpt",
      tasks: [
        { tag: pendingTask.tag, prompt: pendingTask.prompt, attempts: 1 },
      ],
    },
  ]);
});

it("keeps accepted receipts on a partial post and gives only the rejected prompt another attempt", async () => {
  cloroFetch.mockResolvedValueOnce(
    Response.json({
      success: true,
      results: [
        {
          index: 0,
          success: true,
          task: { id: "receipt" },
          credits: { creditsToCharge: 3 },
        },
        { index: 1, success: false, error: { code: "UPSTREAM_ERROR" } },
      ],
    }),
  );
  const posting = postAiBatch(runId, customer, market, {
    engine: "chatgpt",
    tasks,
  });
  await vi.runAllTimersAsync();
  const posted = await posting;
  expect(posted.pending.map((t) => t.tag)).toEqual(["answer-0"]);
  expect(posted.retry).toEqual({
    engine: "chatgpt",
    tasks: [{ tag: "answer-1", prompt: pendingTask.prompt, attempts: 2 }],
  });
});

it("counts DataForSEO concurrency refusals toward the three attempts for that answer", async () => {
  const warn = vi.spyOn(console, "warn");
  const success = {
    status_code: 20000,
    tasks: [
      {
        status_code: 20000,
        cost: 0.001,
        result: [{ markdown: "Answer", sources: [] }],
      },
    ],
  };
  dataforseoFetch
    .mockResolvedValueOnce(Response.json(success))
    .mockResolvedValueOnce(
      Response.json({
        status_code: 20000,
        tasks: [{ status_code: 40209, cost: 0 }],
      }),
    )
    .mockResolvedValueOnce(Response.json({ status_code: 50000 }))
    .mockResolvedValueOnce(Response.json(success));
  const collecting = collectAiLiveBatch(
    runId,
    customer,
    dataforseoMarket,
    liveTasks,
  );
  await vi.runAllTimersAsync();
  await collecting;
  expect(dataforseoFetch).toHaveBeenCalledTimes(4);
  expect(warn).toHaveBeenCalledWith(
    "dataforseo.ai-visibility.retry",
    expect.objectContaining({ attempt: 2, providerCode: 50000 }),
  );
  expect(persistAnswer.mock.calls.map(([row]) => row.observationId)).toEqual([
    "answer-0",
    "answer-1",
  ]);
});

it.each([200, 500])(
  "respects a DataForSEO charge on a top-level outage (HTTP %i)",
  async (status) => {
    dataforseoFetch.mockResolvedValueOnce(
      Response.json({ status_code: 50000, cost: 0.002 }, { status }),
    );
    const collecting = collectAiLiveBatch(runId, customer, dataforseoMarket, [
      liveTasks[0],
    ]);
    await vi.runAllTimersAsync();
    await collecting;
    expect(dataforseoFetch).toHaveBeenCalledOnce();
  },
);

it("keeps authentication failures and transport timeouts out of paid retries", async () => {
  cloroFetch
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockRejectedValueOnce(new DOMException("slow", "TimeoutError"));
  const collecting = collectAiLiveBatch(runId, customer, market, liveTasks);
  await vi.runAllTimersAsync();
  await collecting;
  expect(cloroFetch).toHaveBeenCalledTimes(2);
});

it("counts a scheduled HTTP 500 and an upstream task rejection against the same budget", async () => {
  dataforseoFetch
    .mockResolvedValueOnce(new Response(null, { status: 500 }))
    .mockResolvedValueOnce(
      Response.json({
        status_code: 20000,
        tasks: [
          { status_code: 50000, data: { tag: "answer-0" } },
          { status_code: 40501, data: { tag: "answer-1" } },
        ],
      }),
    );
  const batch = {
    engine: "chatgpt" as const,
    tasks: tasks.map(({ tag, prompt }) => ({ tag, prompt })),
  };
  const { retry } = await postAiBatch(runId, customer, dataforseoMarket, batch);
  if (!retry) throw new Error("Expected another submission");
  const second = postAiBatch(runId, customer, dataforseoMarket, retry);
  await vi.runAllTimersAsync();
  expect((await second).retry?.tasks).toEqual([
    { ...batch.tasks[0], attempts: 2 },
  ]);
  expect(dataforseoFetch).toHaveBeenCalledTimes(2);
});

it.each([
  [429, "CONCURRENCY_LIMIT_EXCEEDED"],
  [500, "UPSTREAM_ERROR"],
] as const)(
  "stops after Cloro reports a charge on HTTP %i",
  async (status, code) => {
    cloroFetch.mockResolvedValueOnce(
      Response.json(
        { error: { code } },
        { status, headers: { "X-Credits-Charged": "6" } },
      ),
    );
    const collecting = collectAiLiveBatch(runId, customer, market, [
      liveTasks[0],
    ]);
    await vi.runAllTimersAsync();
    await collecting;
    expect(cloroFetch).toHaveBeenCalledOnce();
  },
);

it("caps mixed concurrency and server errors at three requests", async () => {
  const busy = { error: { code: "CONCURRENCY_LIMIT_EXCEEDED" } };
  cloroFetch
    .mockResolvedValueOnce(Response.json(busy, { status: 429 }))
    .mockResolvedValueOnce(new Response(null, { status: 500 }))
    .mockResolvedValueOnce(Response.json(busy, { status: 429 }));
  const collecting = collectAiLiveBatch(runId, customer, market, [
    liveTasks[0],
  ]);
  await vi.runAllTimersAsync();
  await collecting;
  expect(cloroFetch).toHaveBeenCalledTimes(3);
});

it("keeps retryable tasks from different holds in separate batches", async () => {
  const failed = {
    task: { id: "private", status: "FAILED" },
    response: { error: { code: "UPSTREAM_ERROR" } },
  };
  for (const _task of tasks)
    cloroFetch.mockResolvedValueOnce(Response.json(failed));
  const round = await collectAiRound(
    runId,
    tasks.map((task, i) => ({ ...task, holdLockId: "hold-" + i })),
    true,
  );
  expect(
    round.retry.map((batch) => [
      batch.holdLockId,
      batch.tasks.map((task) => task.tag),
    ]),
  ).toEqual([
    ["hold-0", ["answer-0"]],
    ["hold-1", ["answer-1"]],
  ]);
});
