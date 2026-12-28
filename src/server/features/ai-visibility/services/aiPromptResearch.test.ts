import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as Tracking from "@/server/lib/dataforseo/ai-tracking";
import type * as ResearchSpendModule from "@/server/billing/researchSpend";

type Run = Parameters<typeof runPromptResearch>;
type StartOptions = {
  id: string;
  params: { promptResearch: Run[0]; customer: Run[1] };
};

vi.mock("cloudflare:workers", () => ({
  env: {
    CLORO_SLOTS: { getByName: () => slots },
    AI_VISIBILITY_WORKFLOW: { create: start, get: getWorkflow },
  },
  waitUntil: vi.fn(),
}));

const {
  aiProvider,
  getMembership,
  slots,
  holdTaskCredits,
  getProjectForOrganization,
  getWorkflow,
  start,
  setCached,
  assertPaidPlan,
  fetchAiTrackingLiveAnswer,
  generateText,
  billResearchSpend,
  isHosted,
  creditsDepleted,
  getCached,
} = vi.hoisted(() => ({
  aiProvider: vi.fn(),
  getMembership: vi.fn(),
  slots: { claim: vi.fn(), release: vi.fn(), finish: vi.fn() },
  holdTaskCredits: vi.fn(),
  getProjectForOrganization: vi.fn(),
  getWorkflow: vi.fn(),
  start: vi.fn(async (_options: StartOptions) => undefined),
  setCached: vi.fn(),
  assertPaidPlan: vi.fn(),
  fetchAiTrackingLiveAnswer: vi.fn(),
  generateText: vi.fn(),
  billResearchSpend: vi.fn<typeof ResearchSpendModule.billResearchSpend>(),
  isHosted: vi.fn(),
  creditsDepleted: vi.fn(),
  getCached: vi.fn(),
}));

vi.mock("./aiVisibilityCost", () => ({ aiProvider }));
vi.mock("@/server/auth/repositories/AuthRepository", () => ({
  AuthRepository: { getMembership },
}));
vi.mock("@/server/features/projects/services/projects", () => ({
  getAccessibleProject: getProjectForOrganization,
}));
vi.mock("ai", () => ({
  generateText,
  Output: { object: (value: unknown) => value },
}));
vi.mock("@/server/lib/openrouter", () => ({
  getResearchModel: vi.fn(),
  requireOpenRouterCostUsd: () => 0.003,
}));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: isHosted,
  getOptionalEnvValue: async (name: string) =>
    name === "CLORO_API_KEY" ? "test" : undefined,
}));
vi.mock("@/server/billing/researchSpend", async (importOriginal) => ({
  ...(await importOriginal<typeof ResearchSpendModule>()),
  billResearchSpend,
}));
vi.mock("@/server/billing/subscription", () => ({
  checkUsageCreditsDepleted: creditsDepleted,
  getUsageCreditsRemaining: async () => ({ ...credits, monthlyRemaining: 0 }),
  holdTaskCredits,
  releaseTaskCredits: async () => undefined,
}));
vi.mock("@/server/lib/dataforseo/ai-tracking", async (original) => ({
  ...(await original<typeof Tracking>()),
  fetchAiTrackingLiveAnswer,
}));
vi.mock("@/server/lib/r2-cache", () => ({
  buildCacheKey: async (prefix: string, params: { previous?: string }) =>
    params.previous ? prefix + "-next" : prefix,
  getCachedStrict: getCached,
  setCached,
}));
vi.mock("./aiVisibilityState", () => ({
  getTracker: async () => ({
    brands: [{ own: true, name: "OpenSEO", domain: "openseo.so", aliases: [] }],
    prompts: [{ text: questions[0], archived: false }],
  }),
}));
vi.mock("@/server/features/ai-search/services/access", () => ({
  assertPaidAiSearchPlan: assertPaidPlan,
}));
vi.mock("../repositories/AiVisibilityRepository", () => ({
  AiVisibilityRepository: {},
}));
vi.mock("@/server/features/projects/repositories/ProjectRepository", () => ({
  ProjectRepository: { getProjectForOrganization },
}));
vi.mock(
  "@/server/features/project-context/repositories/ProjectContextRepository",
  () => ({
    ProjectContextRepository: {
      listSections: async () => [],
      listCompetitors: async () => [],
    },
  }),
);

import { researchAiPrompts, runPromptResearch } from "./aiPromptResearch";
import { customer } from "./aiVisibilityTestFixtures";

const { claim, release } = slots;
const input = { projectId: "project", keyword: "seo tool" } as const;
const credits = { monthlyRemaining: 1, topupRemaining: 0 };
const refusals = ["INSUFFICIENT_CREDITS", "CREDITS_UNAVAILABLE"];
const poll = () => researchAiPrompts({ ...input, poll: true }, customer);
const running = { status: async () => ({ status: "running" }) };
const questions = [
  "Is Moz a good SEO tool?",
  "IS MOZ A GOOD SEO TOOL?",
  "Which SEO tool is free?",
  "Which tool tracks rankings?",
];
const source = { domain: "openseo.so", url: "https://openseo.so", title: null };
const answer = { question: questions[0], answer: "OpenSEO", sources: [source] };
function run() {
  const { params, id } = start.mock.calls[0][0];
  return runPromptResearch(params.promptResearch, params.customer, id);
}

describe("researchAiPrompts", () => {
  beforeEach(() => {
    aiProvider.mockResolvedValue("cloro");
    getMembership.mockResolvedValue({ role: "owner" });
    getProjectForOrganization.mockResolvedValue({ id: input.projectId });
    getWorkflow.mockRejectedValue(
      new Error("WORKFLOW_ERROR: instance does not exist"),
    );
    claim.mockResolvedValue(true);
    slots.finish.mockResolvedValue(undefined);
    holdTaskCredits.mockResolvedValue({ lockId: "task_hold" });
    assertPaidPlan.mockResolvedValue(undefined);
    isHosted.mockResolvedValue(true);
    creditsDepleted.mockResolvedValue({ ...credits, depleted: false });
    const cache = new Map<string, unknown>();
    getCached.mockImplementation(async (key: string) => cache.get(key) ?? null);
    setCached.mockImplementation(async (key: string, value: unknown) => {
      cache.set(key, value);
    });
    generateText.mockImplementation(
      async ({ onStepFinish }: { onStepFinish: (step: object) => unknown }) => {
        await onStepFinish({});
        return { output: { questions } };
      },
    );
  });

  it("checks distinct DataForSEO questions immediately and keeps only cited answers in rank order", async () => {
    aiProvider.mockResolvedValueOnce("dataforseo");
    for (const sources of [[{ url: "https://www.openseo.so/a" }], []])
      fetchAiTrackingLiveAnswer.mockResolvedValueOnce({
        billing: { costUsd: 0.004 },
        data: {
          status: "completed",
          result: { markdown: "OpenSEO.", sources },
        },
      });
    fetchAiTrackingLiveAnswer.mockRejectedValueOnce(new Error("timeout"));
    const initial = await researchAiPrompts(input, customer);
    expect(initial.stage).toBe("researching");
    await run();
    expect(claim).not.toHaveBeenCalled();
    expect(setCached).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ partial: true }),
      900,
    );
    const result = await poll();
    expect(start).toHaveBeenCalledTimes(1);
    expect(fetchAiTrackingLiveAnswer).toHaveBeenCalledTimes(3);
    expect(billResearchSpend).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: "project" }),
      [expect.objectContaining({ provider: "dataforseo", costUsd: 0.008 })],
    );
    expect(result.prompts).toMatchObject([
      {
        text: "Is Moz a good SEO tool?",
        sources: [{ url: "https://www.openseo.so/a", own: true }],
        ownDomainCited: true,
        brandMentioned: true,
        tracked: true,
      },
    ]);
    expect(billResearchSpend).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: "project" }),
      [expect.objectContaining({ provider: "openrouter", costUsd: 0.003 })],
    );
  });

  it("gives a queued run its full minute after a slow hold and returns answers during settlement", async () => {
    const result = { markdown: "OpenSEO.", sources: [source] };
    using request = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ success: true, result }))
      .mockRejectedValue(new DOMException("Timed out", "TimeoutError"));
    vi.useFakeTimers();
    try {
      const queued = await researchAiPrompts(input, customer);
      const { id } = start.mock.calls[0][0];
      claim.mockResolvedValueOnce(false);
      expect(await run()).toBeNull();
      expect(claim).toHaveBeenCalledWith(id, 20);
      expect(holdTaskCredits).not.toHaveBeenCalled();
      expect(generateText).not.toHaveBeenCalled();
      vi.advanceTimersByTime(90_000);
      getWorkflow.mockResolvedValue(running);
      expect(queued).toMatchObject({ running: true, stage: "queued" });
      expect(queued.remainingMs).toBeUndefined();
      expect(await poll()).toEqual(queued);
      expect(await researchAiPrompts(input, customer)).toEqual(queued);
      expect(start).toHaveBeenCalledTimes(1);
      holdTaskCredits.mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 90_000));
        return { lockId: "task_hold" };
      });
      let finish!: () => void;
      const settling = new Promise<void>((resolve) => {
        finish = resolve;
      });
      // Cleanup can outlast the deadline without delaying checks or answers.
      release.mockReturnValueOnce(settling);
      slots.finish.mockReturnValueOnce(settling);
      billResearchSpend
        .mockResolvedValueOnce(undefined)
        .mockReturnValueOnce(settling);
      const work = run();
      await vi.advanceTimersByTimeAsync(70_000);
      expect(holdTaskCredits).toHaveBeenCalledOnce();
      expect(await poll()).toEqual(queued);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(await poll()).toMatchObject({
        stage: "reviewing",
        remainingMs: 60_000,
      });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(aiProvider).toHaveBeenCalledOnce();
      expect(claim).toHaveBeenCalledTimes(2);
      expect(request).toHaveBeenCalledTimes(3);
      expect(await poll()).toMatchObject({
        running: false,
        partial: true,
        prompts: [{ text: "Is Moz a good SEO tool?" }],
      });
      expect(slots.finish).toHaveBeenCalledWith(id, 0, false);
      expect(slots.finish).toHaveBeenCalledWith(id, 1, true);
      expect(slots.finish).toHaveBeenCalledWith(id, 2, true);
      finish();
      await work;
      expect(release).toHaveBeenCalledExactlyOnceWith(id, 3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the self-hosted deadline and only starts again on explicit retry", async () => {
    isHosted.mockResolvedValue(false);
    await researchAiPrompts(input, customer);
    const { id } = start.mock.calls[0][0];
    vi.useFakeTimers();
    try {
      vi.advanceTimersByTime(60_000);
      getWorkflow.mockImplementation(async (key: string) => {
        if (key !== id) throw new Error("Workflow not found");
        return running;
      });
      await expect(run()).rejects.toMatchObject({
        code: "UPSTREAM_UNAVAILABLE",
      });
      expect(claim).not.toHaveBeenCalled();
      expect(generateText).not.toHaveBeenCalled();
      await expect(poll()).rejects.toMatchObject({
        code: "UPSTREAM_UNAVAILABLE",
      });
      expect(start).toHaveBeenCalledTimes(1);
      expect(await researchAiPrompts(input, customer)).toMatchObject({
        running: true,
        prompts: [],
      });
      expect(start).toHaveBeenCalledTimes(2);
      expect(start.mock.calls[1][0].id).not.toBe(id);
    } finally {
      vi.useRealTimers();
    }
  });

  it("finishes when all generated questions have cited answers", async () => {
    isHosted.mockResolvedValue(false);
    await researchAiPrompts(input, customer);
    const { id } = start.mock.calls[0][0];
    getWorkflow.mockResolvedValue(running);
    expect((await poll()).stage).toBe("researching");
    await setCached(`prompt-research-count:${id}`, 3);
    expect((await poll()).stage).toBe("collecting");
    for (let i = 0; i < 3; i++)
      await setCached(`prompt-research-answer:${id}:${i}`, {
        question: `Which tool supports workflow ${i}?`,
        answer: answer.answer,
        sources: answer.sources,
      });
    const result = await poll();
    expect(result.prompts).toHaveLength(3);
    expect(result.running).toBe(false);
    expect(result.partial).toBe(false);
  });

  it("shares the active topic with a teammate without starting another batch", async () => {
    getWorkflow.mockResolvedValueOnce(running);
    getCached.mockResolvedValueOnce({
      id: "active-run",
      deadline: Date.now() + 60_000,
    });
    expect(
      (await researchAiPrompts(input, { ...customer, userId: "teammate" }))
        .running,
    ).toBe(true);
    expect(start).not.toHaveBeenCalled();
  });

  it("recovers a missing receipt before retrying a finished workflow", async () => {
    getWorkflow.mockResolvedValueOnce({
      status: async () => ({ status: "errored" }),
    });
    await researchAiPrompts(input, customer);
    expect(setCached.mock.calls[0][1]).toMatchObject({ id: "prompt-research" });
    expect(start.mock.calls[0][0].id).toBe("prompt-research-next");
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("requires an active project in the billing organization before reading research", async () => {
    getProjectForOrganization.mockResolvedValue(null);
    await expect(researchAiPrompts(input, customer)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(getCached).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });

  it("refuses research when hosted credits are used up before buying any data", async () => {
    creditsDepleted.mockResolvedValue({ depleted: true });

    await expect(researchAiPrompts(input, customer)).rejects.toMatchObject({
      code: "INSUFFICIENT_CREDITS",
    });
    expect(fetchAiTrackingLiveAnswer).not.toHaveBeenCalled();
    expect(generateText).not.toHaveBeenCalled();
  });

  it.each(refusals)("reports %s until explicit retry", async (code) => {
    await researchAiPrompts(input, customer);
    const { id } = start.mock.calls[0][0];
    const depleted = code === "INSUFFICIENT_CREDITS";
    if (depleted) creditsDepleted.mockResolvedValueOnce({ depleted });
    else holdTaskCredits.mockResolvedValueOnce(null);
    const output = await run();
    expect(release).toHaveBeenCalledExactlyOnceWith(id, 0);
    expect(holdTaskCredits).toHaveBeenCalledTimes(depleted ? 0 : 1);
    expect(generateText).not.toHaveBeenCalled();
    getWorkflow.mockImplementation(async (key: string) => {
      if (key !== id) throw new Error("Workflow not found");
      return { status: async () => ({ status: "complete", output }) };
    });
    await expect(poll()).rejects.toMatchObject({ code });
    expect(creditsDepleted).toHaveBeenCalledTimes(2);
    expect(start).toHaveBeenCalledOnce();
    await researchAiPrompts(input, customer);
    expect(start).toHaveBeenCalledTimes(2);
    expect(start.mock.calls[1][0].id).not.toBe(id);
  });

  it("rechecks a queued topic's paid plan before taking a hold", async () => {
    await researchAiPrompts(input, customer);
    assertPaidPlan.mockRejectedValueOnce(new Error("PAYMENT_REQUIRED"));
    await expect(run()).rejects.toThrow("PAYMENT_REQUIRED");
    expect(holdTaskCredits).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledOnce();
  });

  it("releases the reservation without spending if the requester became a viewer", async () => {
    await researchAiPrompts(input, customer);
    getMembership.mockResolvedValueOnce({ role: "viewer" });
    await expect(run()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(holdTaskCredits).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledOnce();
  });

  it("refuses research without the paid plan before buying any data", async () => {
    assertPaidPlan.mockRejectedValue(new Error("PAYMENT_REQUIRED"));

    await expect(researchAiPrompts(input, customer)).rejects.toThrow(
      "PAYMENT_REQUIRED",
    );
    expect(fetchAiTrackingLiveAnswer).not.toHaveBeenCalled();
    expect(generateText).not.toHaveBeenCalled();
  });

  it("reuses cached answers without buying new research", async () => {
    getCached
      .mockResolvedValueOnce({ id: "finished", deadline: Date.now() - 1 })
      .mockResolvedValueOnce({ partial: false, answers: [answer] });
    const result = await researchAiPrompts(input, customer);

    expect(generateText).not.toHaveBeenCalled();
    expect(result.prompts[0].text).toBe(answer.question);
  });
});
