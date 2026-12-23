import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkflowStep } from "cloudflare:workers";
import { AiVisibilityWorkflow } from "./AiVisibilityWorkflow";

const mocks = vi.hoisted(() => ({
  prepare: vi.fn(),
  post: vi.fn(),
  live: vi.fn(),
  collect: vi.fn(),
  late: vi.fn(),
  settle: vi.fn(),
  finalize: vi.fn(),
  markFailed: vi.fn(),
  sleep: vi.fn(),
  sleepUntil: vi.fn(),
  steps: vi.fn(),
}));
vi.mock("cloudflare:workers", () => ({ WorkflowEntrypoint: vi.fn() }));
vi.mock("@/server/features/ai-visibility/services/aiPromptResearch", () => ({
  runPromptResearch: vi.fn(),
}));
vi.mock("@/server/features/ai-visibility/services/aiResearchKeywords", () => ({
  runAiResearchSetup: vi.fn(),
}));
vi.mock(
  "@/server/features/ai-visibility/services/aiVisibilityCollection",
  () => ({
    prepareAiRun: mocks.prepare,
    postAiBatch: mocks.post,
    collectAiLiveBatch: mocks.live,
    collectAiRound: mocks.collect,
    collectLateAiAnswers: mocks.late,
  }),
);
vi.mock(
  "@/server/features/ai-visibility/services/aiVisibilityRunOutcome",
  () => ({
    finalizeAiRun: mocks.finalize,
    markAiRunFailed: mocks.markFailed,
  }),
);
vi.mock("@/server/features/ai-visibility/services/aiVisibilityBilling", () => ({
  settleAiRun: mocks.settle,
}));
vi.mock("./pgStep", () => ({
  pgStep: (
    _step: unknown,
    name: string,
    config: unknown,
    fn: () => Promise<unknown>,
  ) => {
    mocks.steps(name, config);
    return fn();
  },
}));

const customer = {
  organizationId: "organization",
  userId: "user",
  userEmail: "user@example.com",
};
const task = { tag: "answer", taskId: "task", engine: "chatgpt" };
const hold = {
  hold: { lockId: "lock" },
  path: [],
  tasks: [task],
  provider: "dataforseo",
  chargeAt: "submission",
  creditFeature: "ai_prompt_responses",
};
function execute() {
  // The mocked base and pgStep use no execution context, bindings, or step methods besides the sleeps.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- minimal test runtime boundary
  const workflow = new AiVisibilityWorkflow({} as ExecutionContext, {} as Env);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- pgStep is mocked; only the sleeps execute
  const step = {
    sleep: mocks.sleep,
    sleepUntil: mocks.sleepUntil,
  } as unknown as WorkflowStep;
  return workflow.run(
    {
      payload: { runId: "run", customer },
      instanceId: "run",
      timestamp: new Date(),
    },
    step,
  );
}
beforeEach(() => {
  mocks.prepare.mockResolvedValue({
    market: { locationCode: 2840, languageCode: "en" },
    modelBatches: [],
    live: false,
    batches: [
      { engine: "chatgpt", tasks: [] },
      { engine: "gemini", tasks: [] },
    ],
  });
  mocks.post.mockResolvedValue({ pending: [task], hold });
  mocks.collect.mockResolvedValue({ pending: [], retry: [] });
  mocks.late.mockResolvedValue({ pending: [] });
});

describe("AI visibility workflow", () => {
  it("posts each batch in a step that never retries, then collects and finalizes", async () => {
    await execute();
    expect(mocks.post).toHaveBeenCalledTimes(2);
    expect(mocks.steps).toHaveBeenCalledWith("post-1", {
      retries: { limit: 0, delay: "1 second" },
      timeout: "5 minutes",
    });
    expect(mocks.collect).toHaveBeenCalledExactlyOnceWith(
      "run",
      [task, task],
      true,
    );
    expect(mocks.sleep).toHaveBeenCalledOnce();
    expect(mocks.settle).toHaveBeenCalledExactlyOnceWith(
      "run",
      customer,
      [hold, hold],
      {},
    );
    expect(mocks.finalize).toHaveBeenCalledExactlyOnceWith("run");
  });

  it("settles accepted and retried prompts together on the original reservation", async () => {
    const retry = {
      holdLockId: "lock",
      engine: "chatgpt",
      tasks: [{ tag: "other", prompt: "Other prompt", attempts: 1 }],
    };
    const other = { ...task, tag: "other", taskId: "second" };
    const first = { ...hold, postedCostUsd: 0.001 };
    const second = { ...hold, tasks: [other], postedCostUsd: 0.002 };
    mocks.post
      .mockResolvedValueOnce({ pending: [task], hold: first, retry })
      .mockResolvedValueOnce({ pending: [other], hold: second })
      .mockResolvedValueOnce({ pending: [], hold: null });
    await execute();
    expect(mocks.steps).toHaveBeenCalledWith(
      "post-0-retry-1",
      expect.objectContaining({
        retries: { limit: 0, delay: "1 second" },
      }),
    );
    expect(mocks.post).toHaveBeenNthCalledWith(
      2,
      "run",
      customer,
      expect.anything(),
      retry,
      expect.objectContaining({ hold: hold.hold }),
    );
    expect(mocks.collect).toHaveBeenCalledExactlyOnceWith(
      "run",
      [task, other],
      true,
    );
    expect(mocks.settle).toHaveBeenCalledExactlyOnceWith(
      "run",
      customer,
      [{ ...hold, tasks: [task, other], postedCostUsd: 0.003 }],
      {},
    );
    expect(mocks.settle.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.finalize.mock.invocationCallOrder[0],
    );
  });

  it("restores each provider's billing terms on older workflow checkpoints", async () => {
    const saved = { hold: hold.hold, path: [], tasks: [task] };
    mocks.post
      .mockResolvedValueOnce({ pending: [], hold: saved })
      .mockResolvedValueOnce({
        pending: [],
        hold: { ...saved, creditFeature: "ai_prompt_responses" },
      });
    await execute();
    expect(mocks.settle.mock.calls[0][2]).toMatchObject([
      { provider: "dataforseo", chargeAt: "submission" },
      { provider: "cloro", chargeAt: "completion" },
    ]);
  });

  it("polls the bare task list an older deploy's post step saved, with no hold to settle", async () => {
    mocks.post.mockResolvedValue([task]);
    await execute();
    expect(mocks.collect).toHaveBeenCalledWith("run", [task, task], true);
    expect(mocks.settle).not.toHaveBeenCalled();
  });

  it("asks the model API for Claude and Perplexity, then reads queued answers before sleeping", async () => {
    mocks.prepare.mockResolvedValue({
      market: { locationCode: 2840, languageCode: "en" },
      modelBatches: [{ engine: "claude", tasks: [] }],
      live: false,
      batches: [{ engine: "chatgpt", tasks: [] }],
    });
    await execute();
    expect(mocks.live).toHaveBeenCalledOnce();
    expect(mocks.steps).toHaveBeenCalledWith("read-model-0", {
      retries: { limit: 2, delay: "10 seconds" },
      timeout: "5 minutes",
    });
    expect(mocks.sleep).not.toHaveBeenCalled();
    expect(mocks.finalize).toHaveBeenCalledExactlyOnceWith("run");
  });

  it("collects a manual run's live batches without posting or polling", async () => {
    mocks.prepare.mockResolvedValue({
      market: { locationCode: 2840, languageCode: "en" },
      modelBatches: [],
      live: true,
      batches: [[]],
    });
    mocks.live.mockImplementationOnce(
      async (
        checkpoint: (
          attempt: number,
          run: () => Promise<void>,
        ) => Promise<void>,
      ) => {
        for (const attempt of [1, 2, 3])
          await checkpoint(attempt, async () => {});
      },
    );
    await execute();
    for (const name of ["live-0", "live-0-retry-1", "live-0-retry-2"])
      expect(mocks.steps).toHaveBeenCalledWith(name, {
        retries: { limit: 0, delay: "1 second" },
        timeout: "10 minutes",
      });
    expect(mocks.post).not.toHaveBeenCalled();
    expect(mocks.sleep).not.toHaveBeenCalled();
    expect(mocks.finalize).toHaveBeenCalledExactlyOnceWith("run");
  });

  it("finishes the run when the collection window closes, then reads missing answers late before settling", async () => {
    mocks.collect.mockResolvedValue({ pending: [task], retry: [] });
    await execute();
    expect(mocks.sleep).toHaveBeenCalledTimes(9);
    expect(mocks.finalize).toHaveBeenCalledOnce();
    expect(mocks.late).toHaveBeenCalledExactlyOnceWith("run", [task]);
    expect(mocks.finalize.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.late.mock.invocationCallOrder[0],
    );
    expect(mocks.late.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.settle.mock.invocationCallOrder[0],
    );
  });

  it("reads a large run in parts, and keeps polling only while answers arrive", async () => {
    mocks.prepare.mockResolvedValue({
      market: { locationCode: 2840, languageCode: "en" },
      answers: 1000,
      modelBatches: [],
      live: false,
      batches: Array.from({ length: 10 }, () => ({
        engine: "chatgpt",
        tasks: [],
      })),
    });
    mocks.post.mockResolvedValue({
      pending: Array.from({ length: 100 }, () => task),
      hold: null,
    });
    // One answer of each part arrives per read, up to the 12th round.
    mocks.collect.mockImplementation(async (_run, tasks: unknown[]) => ({
      pending: tasks.slice(mocks.sleep.mock.calls.length < 12 ? 1 : 0),
      retry: [],
    }));

    await execute();

    expect(mocks.collect.mock.calls[0][1]).toHaveLength(500);
    expect(mocks.steps).toHaveBeenCalledWith(
      "read-0-part-1",
      expect.anything(),
    );
    expect(mocks.sleep).toHaveBeenCalledTimes(12);
    expect(mocks.finalize).toHaveBeenCalledOnce();
  });

  it("keeps final Cloro charges from both normal and late checkpoints", async () => {
    mocks.collect
      .mockResolvedValueOnce({
        pending: [task],
        retry: [],
        cloroCosts: { first: 0.00155 },
      })
      .mockResolvedValue({ pending: [task], retry: [] });
    mocks.late.mockResolvedValue({ pending: [], taskCosts: { answer: 0 } });
    await execute();
    expect(mocks.settle).toHaveBeenCalledExactlyOnceWith(
      "run",
      customer,
      [hold, hold],
      { first: 0.00155, answer: 0 },
    );
  });

  it("stops reading late answers before the credit hold expires, then settles", async () => {
    mocks.collect.mockResolvedValue({ pending: [task], retry: [] });
    mocks.late.mockResolvedValue({ pending: [task] });
    await execute();
    // Every 30 minutes for the 23 hours before the 24-hour hold expires.
    expect(mocks.late).toHaveBeenCalledTimes(45);
    expect(mocks.settle).toHaveBeenCalledOnce();
  });

  it("gives a replacement on the final poll time to finish, bounded by the two retries", async () => {
    const batch = { engine: "chatgpt", tasks: [{ tag: "answer", prompt: "" }] };
    for (let i = 0; i < 8; i++)
      mocks.collect.mockResolvedValueOnce({ pending: [task], retry: [] });
    mocks.collect
      .mockResolvedValueOnce({ pending: [], retry: [batch] })
      .mockResolvedValueOnce({ pending: [], retry: [batch] });
    await execute();
    expect(mocks.post).toHaveBeenCalledWith(
      "run",
      customer,
      expect.anything(),
      batch,
      undefined,
    );
    expect(mocks.collect).toHaveBeenCalledTimes(11);
    expect(mocks.steps).toHaveBeenCalledWith("repost-8-0", {
      retries: { limit: 0, delay: "1 second" },
      timeout: "5 minutes",
    });
    expect(mocks.collect).toHaveBeenLastCalledWith(
      "run",
      expect.anything(),
      false,
    );
  });

  it("keeps collecting when a live batch's step fails, and finalizes what arrived", async () => {
    mocks.prepare.mockResolvedValue({
      market: { locationCode: 2840, languageCode: "en" },
      modelBatches: [],
      live: true,
      batches: [[], []],
    });
    mocks.live.mockRejectedValueOnce(new Error("internal workflows error"));
    await execute();
    expect(mocks.live).toHaveBeenCalledTimes(2);
    expect(mocks.finalize).toHaveBeenCalledExactlyOnceWith("run");
    expect(mocks.markFailed).not.toHaveBeenCalled();
  });

  it("gives the free bookkeeping steps retries", async () => {
    await execute();
    for (const name of ["prepare", "finalize"])
      expect(mocks.steps).toHaveBeenCalledWith(name, {
        retries: { limit: 2, delay: "10 seconds" },
        timeout: "2 minutes",
      });
  });

  it("fails the run when preparation fails", async () => {
    const error = new Error();
    mocks.prepare.mockRejectedValue(error);
    await expect(execute()).rejects.toThrow(error);
    expect(mocks.post).not.toHaveBeenCalled();
    expect(mocks.markFailed).toHaveBeenCalledExactlyOnceWith("run");
    expect(mocks.steps).toHaveBeenCalledWith("mark-failed", {
      retries: { limit: 2, delay: "10 seconds" },
      timeout: "2 minutes",
    });
  });

  it("does not log a rejected poll sleep as a failure, but still marks the run failed", async () => {
    const error = new Error();
    mocks.sleep.mockRejectedValueOnce(error);
    const consoleError = vi.spyOn(console, "error");
    await expect(execute()).rejects.toThrow(error);
    expect(consoleError).not.toHaveBeenCalled();
    // A failed workflow still settles its open holds.
    expect(mocks.settle).toHaveBeenCalledExactlyOnceWith(
      "run",
      customer,
      [hold, hold],
      {},
    );
    expect(mocks.markFailed).toHaveBeenCalledExactlyOnceWith("run");
  });
});
