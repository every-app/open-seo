import { beforeEach, expect, it, vi } from "vitest";
import type * as Tracking from "@/server/lib/dataforseo/ai-tracking";
import { AppError } from "@/server/lib/errors";
import { CLORO_USD_PER_CREDIT } from "@/server/lib/cloro/pricing";
import { collectAnswers, readAnswers, runPromptBatch } from "./aiPromptAnswers";
import { customer } from "./aiVisibilityTestFixtures";
import type { billResearchSpend as settle } from "@/server/billing/researchSpend";

const {
  getWorkflow,
  start,
  billResearchSpend,
  fetchAiTrackingLiveAnswer,
  getCached,
  setCached,
} = vi.hoisted(() => ({
  getWorkflow: vi.fn(),
  start:
    vi.fn<
      (options: {
        id: string;
        params: { promptBatch: Parameters<typeof runPromptBatch>[0] };
      }) => Promise<void>
    >(),
  billResearchSpend: vi.fn<typeof settle>(),
  fetchAiTrackingLiveAnswer: vi.fn(),
  getCached: vi.fn(),
  setCached: vi.fn(),
}));
vi.mock("cloudflare:workers", () => ({
  env: { AI_VISIBILITY_WORKFLOW: { create: start, get: getWorkflow } },
  waitUntil: vi.fn(),
}));
vi.mock("@/server/billing/researchSpend", () => ({ billResearchSpend }));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: async () => true,
  getOptionalEnvValue: async (key: string) =>
    key === "CLORO_API_KEY" ? "test" : undefined,
}));
vi.mock("@/server/lib/dataforseo/ai-tracking", async (original) => ({
  ...(await original<typeof Tracking>()),
  fetchAiTrackingLiveAnswer,
}));
vi.mock("@/server/lib/r2-cache", () => ({
  getCachedStrict: getCached,
  setCached,
}));

const questions = Array.from(
  { length: 20 },
  (_, i) => `Which SEO tool supports workflow ${i}?`,
);

const children = new Map<string, ReturnType<typeof runPromptBatch>>();
beforeEach(() => {
  children.clear();
  const cache = new Map<string, unknown>();
  setCached.mockImplementation(async (key: string, value: unknown) => {
    cache.set(key, value);
  });
  getCached.mockImplementation(async (key: string) => cache.get(key) ?? null);
  start.mockImplementation(async ({ id, params }) => {
    children.set(id, runPromptBatch(params.promptBatch, customer));
  });
});

function citedCloroAnswer() {
  return Response.json(
    {
      success: true,
      result: {
        markdown: "Try OpenSEO",
        sources: [{ url: "https://openseo.so/" }],
      },
    },
    { headers: { "X-Credits-Charged": "7" } },
  );
}

it("keeps partial Prompt Research results without replaying a gateway timeout", async () => {
  using request = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(citedCloroAnswer())
    .mockResolvedValueOnce(new Response(null, { status: 524 }))
    .mockRejectedValue(new Error("Unexpected retry"));
  const result = await collectAnswers(
    {
      questions: questions.slice(0, 2),
      runId: "cloro-partial",
      deadline: Date.now() + 60_000,
      provider: "cloro",
    },
    customer,
  );
  expect(request).toHaveBeenCalledTimes(2);
  expect(result.partial).toBe(true);
});

it("waits through repeated free Cloro refusals on the original research deadline and settles once", async () => {
  const busy = { error: { code: "CONCURRENCY_LIMIT_EXCEEDED" } };
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(citedCloroAnswer())
    .mockResolvedValueOnce(Response.json(busy, { status: 429 }))
    .mockResolvedValueOnce(
      Response.json(busy, {
        status: 429,
        headers: { "X-Credits-Charged": "2" },
      }),
    )
    .mockResolvedValueOnce(
      Response.json(
        { error: { code: "UPSTREAM_ERROR" } },
        { status: 503, headers: { "X-Credits-Charged": "2" } },
      ),
    )
    .mockResolvedValueOnce(Response.json(busy, { status: 429 }))
    .mockResolvedValueOnce(Response.json(busy, { status: 429 }))
    .mockResolvedValueOnce(Response.json(busy, { status: 429 }))
    .mockResolvedValueOnce(citedCloroAnswer());
  vi.useFakeTimers();
  vi.stubGlobal("fetch", request);
  try {
    const run = collectAnswers(
      {
        questions: questions.slice(0, 4),
        runId: "cloro-run",
        deadline: Date.now() + 60_000,
        provider: "cloro",
      },
      customer,
    );
    await vi.runAllTimersAsync();
    const result = await run;
    expect(request).toHaveBeenCalledTimes(8);
    const refused = request.mock.calls[1][1];
    for (const [, retry] of request.mock.calls.slice(4)) {
      expect(retry?.body).toBe(refused?.body);
      expect(retry?.signal).toBe(refused?.signal);
    }
    expect(request.mock.calls[0][1]?.body).toContain(
      '"disableWebSearch":false',
    );
    expect(fetchAiTrackingLiveAnswer).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      partial: true,
      answers: [
        { question: questions[0], sources: [{ domain: "openseo.so" }] },
        { question: questions[1], sources: [{ domain: "openseo.so" }] },
      ],
    });
    expect(billResearchSpend).toHaveBeenCalledTimes(1);
    const [charge] = billResearchSpend.mock.calls[0][1];
    expect(charge.provider).toBe("cloro");
    expect(charge.costUsd).toBeCloseTo(18 * CLORO_USD_PER_CREDIT, 8);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it("reports a polling deadline separately from a failed batch", async () => {
  vi.useFakeTimers();
  using warn = vi.spyOn(console, "warn");
  using error = vi.spyOn(console, "error");
  using info = vi.spyOn(console, "info");
  try {
    getWorkflow.mockResolvedValue({
      status: async () => ({ status: "running" }),
    });
    fetchAiTrackingLiveAnswer.mockResolvedValue({
      billing: { costUsd: 0.004 },
      data: {
        status: "completed",
        result: {
          markdown: "OpenSEO.",
          sources: [{ url: "https://openseo.so/" }],
        },
      },
    });
    const run = collectAnswers(
      {
        questions: questions.slice(0, 5),
        runId: "slow",
        deadline: Date.now() + 1000,
        provider: "dataforseo",
      },
      customer,
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect((await run).partial).toBe(false);
    expect(info).toHaveBeenCalledWith(
      "ai-visibility.prompt-answers.summary",
      expect.objectContaining({
        requested: 5,
        returned: 5,
        uncited: 0,
        missing: 0,
        deadlineBatches: 1,
        failedBatches: 0,
      }),
    );
    expect(warn).toHaveBeenCalledWith(
      "ai-visibility.prompt-batch.deadline",
      expect.objectContaining({ runId: "slow", batch: 1 }),
    );
    expect(error).not.toHaveBeenCalledWith(
      "ai-visibility.prompt-batch.failed",
      expect.anything(),
    );
  } finally {
    vi.useRealTimers();
  }
});

it("ends a provider outage after one wave and settles only reported costs", async () => {
  vi.useFakeTimers();
  try {
    const deadline = Date.now() + 60_000;
    getWorkflow.mockImplementation(async (id: string) => ({
      status: async () => ({
        status: "complete",
        output: await children.get(id),
      }),
    }));
    fetchAiTrackingLiveAnswer
      .mockImplementation(async ({ deadline: end }: { deadline: number }) => {
        await new Promise((resolve) => setTimeout(resolve, end - Date.now()));
        throw new AppError("UPSTREAM_UNAVAILABLE");
      })
      .mockRejectedValueOnce(
        new AppError("UPSTREAM_UNAVAILABLE", undefined, {
          chargedUsd: "0.004",
        }),
      );
    const failed = expect(
      collectAnswers(
        { questions, runId: "outage", deadline, provider: "dataforseo" },
        customer,
      ),
    ).rejects.toMatchObject({ code: "UPSTREAM_UNAVAILABLE" });
    await vi.advanceTimersByTimeAsync(60_000);
    await failed;
    expect(fetchAiTrackingLiveAnswer).toHaveBeenCalledTimes(20);
    expect(billResearchSpend).toHaveBeenCalledTimes(1);
    expect(billResearchSpend.mock.calls[0][1][0].costUsd).toBe(0.004);
  } finally {
    vi.useRealTimers();
  }
});

it("shows early citations while all five groups are working and keeps the final ranking", async () => {
  using info = vi.spyOn(console, "info");
  using error = vi.spyOn(console, "error");
  let release!: () => void;
  const slow = new Promise<void>((resolve) => {
    release = resolve;
  });
  const cited = {
    billing: { costUsd: 0.004 },
    data: {
      status: "completed",
      result: {
        markdown: "OpenSEO.",
        sources: [{ url: "https://openseo.so/a" }],
      },
    },
  };
  let calls = 0;
  fetchAiTrackingLiveAnswer.mockImplementation(
    async ({ task }: { task: { prompt: string } }) => {
      calls++;
      if (task.prompt === questions[0]) await slow;
      if (questions.slice(4, 7).includes(task.prompt))
        return {
          ...cited,
          data: {
            status: "completed",
            result: { markdown: "OpenSEO.", sources: [] },
          },
        };
      if (questions.slice(1, 4).includes(task.prompt))
        return { ...cited, data: { status: "completed", result: null } };
      return cited;
    },
  );
  // Hold one uncited answer's charge until after the first recovery read.
  const lateKey = "prompt-research-cost:prompt-research:4";
  let publish!: () => void;
  const waiting = new Promise<void>((resolve) => {
    publish = resolve;
  });
  const cache = new Map<string, unknown>();
  setCached.mockImplementation(async (key: string, value: unknown) => {
    if (key === lateKey) await waiting;
    cache.set(key, value);
  });
  getCached.mockImplementation(async (key: string) => {
    const value = cache.get(key);
    if (key === lateKey) publish();
    return value ?? null;
  });
  getWorkflow.mockImplementation(async (id: string) => ({
    status: async () => {
      // One sibling lost its final output. Its four receipts include
      // three uncited answers and must still count toward the single charge.
      if (id.endsWith("-1")) return { status: "errored" };
      return { status: "complete", output: await children.get(id) };
    },
  }));
  const run = collectAnswers(
    {
      questions,
      runId: "prompt-research",
      deadline: Date.now() + 60_000,
      provider: "dataforseo",
    },
    customer,
  );
  await vi.waitFor(() => expect(calls).toBe(20));
  await vi.waitFor(() =>
    expect(cache.has("prompt-research-answer:prompt-research:7")).toBe(true),
  );
  const early = await readAnswers("prompt-research");
  expect(early.answers[0].question).toBe(questions[7]);
  expect(children.size).toBe(4);
  expect(calls).toBe(20);
  release();
  const result = await run;
  expect(calls).toBe(20);
  expect(billResearchSpend).toHaveBeenCalledTimes(1);
  const [, charges] = billResearchSpend.mock.calls[0];
  expect(charges).toHaveLength(1);
  expect(charges[0].provider).toBe("dataforseo");
  expect(charges[0].costUsd).toBeCloseTo(0.08, 8);

  expect(result.partial).toBe(true);
  expect(error).toHaveBeenCalledWith(
    "ai-visibility.prompt-batch.failed",
    expect.objectContaining({ batch: 1, stage: "poll" }),
  );
  expect(info).toHaveBeenCalledWith(
    "ai-visibility.prompt-answers.summary",
    expect.objectContaining({
      returned: 14,
      uncited: 3,
      missing: 3,
      failedBatches: 1,
    }),
  );
  expect(result.answers.map((p) => p.question)).toEqual([
    questions[0],
    ...questions.slice(7),
  ]);
});
