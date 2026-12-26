import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as Tracking from "@/server/lib/dataforseo/ai-tracking";
import type * as ResearchSpendModule from "@/server/billing/researchSpend";

vi.mock("cloudflare:workers", () => ({
  env: {
    AI_VISIBILITY_WORKFLOW: {
      create: start,
      get: getWorkflow,
    },
  },
  waitUntil: vi.fn(),
}));

const {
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
  getTracker,
  listResearchKeywords,
  replaceResearchKeywords,
} = vi.hoisted(() => ({
  getProjectForOrganization: vi.fn(),
  getWorkflow: vi.fn(),
  start: vi.fn<
    (options: {
      id: string;
      params: {
        promptResearch: Parameters<typeof runPromptResearch>[0];
        customer: Parameters<typeof runPromptResearch>[1];
      };
    }) => Promise<void>
  >(),
  setCached: vi.fn(),
  assertPaidPlan: vi.fn(),
  fetchAiTrackingLiveAnswer: vi.fn(),
  generateText: vi.fn(),
  billResearchSpend: vi.fn<typeof ResearchSpendModule.billResearchSpend>(),
  isHosted: vi.fn(),
  creditsDepleted: vi.fn(),
  getCached: vi.fn(),
  getTracker: vi.fn(),
  listResearchKeywords: vi.fn(),
  replaceResearchKeywords: vi.fn(),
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
  getOptionalEnvValue: async () => undefined,
}));
vi.mock("@/server/billing/researchSpend", async (importOriginal) => ({
  ...(await importOriginal<typeof ResearchSpendModule>()),
  billResearchSpend,
}));
vi.mock("@/server/billing/subscription", () => ({
  checkUsageCreditsDepleted: creditsDepleted,
  holdTaskCredits: async () => ({ lockId: "task_hold" }),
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
vi.mock("./aiVisibilityState", () => ({ getTracker }));
vi.mock("@/server/features/ai-search/services/access", () => ({
  assertPaidAiSearchPlan: assertPaidPlan,
}));
vi.mock("../repositories/AiVisibilityRepository", () => ({
  AiVisibilityRepository: { listResearchKeywords, replaceResearchKeywords },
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

import {
  listAiResearchKeywords,
  researchAiPrompts,
  runPromptResearch,
  updateAiResearchKeywords,
} from "./aiPromptResearch";
import { customer } from "./aiVisibilityTestFixtures";

const input = { projectId: "project", keyword: "seo tool" } as const;
const poll = () => researchAiPrompts({ ...input, poll: true }, customer);
const running = { status: async () => ({ status: "running" }) };

describe("researchAiPrompts", () => {
  beforeEach(() => {
    getProjectForOrganization.mockResolvedValue({ id: input.projectId });
    getWorkflow.mockRejectedValue(
      new Error("WORKFLOW_ERROR: instance does not exist"),
    );
    assertPaidPlan.mockResolvedValue(undefined);
    isHosted.mockResolvedValue(true);
    creditsDepleted.mockResolvedValue({ depleted: false });
    const cache = new Map<string, unknown>();
    getCached.mockImplementation(async (key: string) => cache.get(key) ?? null);
    setCached.mockImplementation(async (key: string, value: unknown) => {
      cache.set(key, value);
    });
    start.mockResolvedValue(undefined);
    getTracker.mockResolvedValue({
      brands: [
        { own: true, name: "OpenSEO", domain: "openseo.so", aliases: [] },
      ],
      prompts: [{ text: "Is Moz a good SEO tool?", archived: false }],
    });
    fetchAiTrackingLiveAnswer.mockImplementation(
      async ({ task }: { task: { prompt: string } }) => {
        if (task.prompt === "Which tool tracks rankings?")
          throw new Error("timeout");
        return {
          billing: { costUsd: 0.004 },
          data: {
            status: "completed",
            result: {
              markdown: "OpenSEO.",
              sources: task.prompt.startsWith("Is Moz")
                ? [{ url: "https://www.openseo.so/a" }]
                : [],
            },
          },
        };
      },
    );
    generateText.mockImplementation(
      async ({ onStepFinish }: { onStepFinish: (step: object) => unknown }) => {
        await onStepFinish({});
        return {
          output: {
            questions: [
              "Is Moz a good SEO tool?",
              "IS MOZ A GOOD SEO TOOL?",
              "Which SEO tool is free?",
              "Which tool tracks rankings?",
            ],
          },
        };
      },
    );
  });

  it("checks distinct questions and keeps only cited answers in rank order", async () => {
    expect((await researchAiPrompts(input, customer)).running).toBe(true);
    const { params } = start.mock.calls[0][0];
    await runPromptResearch(
      params.promptResearch,
      params.customer,
      "prompt-research",
    );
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

  it("returns cited answers at one minute even while the workflow settles", async () => {
    vi.useFakeTimers();
    try {
      const deadline = Date.now() + 60_000;
      await researchAiPrompts(input, customer);
      const { params, id } = start.mock.calls[0][0];
      vi.advanceTimersByTime(6000);
      let finish!: () => void;
      const settling = new Promise<void>((resolve) => {
        finish = resolve;
      });
      billResearchSpend
        .mockResolvedValueOnce(undefined)
        .mockReturnValueOnce(settling);
      const run = runPromptResearch(params.promptResearch, customer, id);
      getWorkflow.mockResolvedValue(running);
      await vi.advanceTimersByTimeAsync(0);
      expect((await poll()).stage).toBe("reviewing");
      await vi.advanceTimersByTimeAsync(54_000);
      expect(fetchAiTrackingLiveAnswer).toHaveBeenCalledWith(
        expect.objectContaining({ deadline }),
      );
      const result = await poll();
      expect(result).toMatchObject({
        running: false,
        partial: true,
        prompts: [{ text: "Is Moz a good SEO tool?" }],
      });
      finish();
      await run;
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops an empty search at its deadline and only starts again on explicit retry", async () => {
    await researchAiPrompts(input, customer);
    const { params, id } = start.mock.calls[0][0];
    vi.useFakeTimers();
    try {
      vi.setSystemTime(params.promptResearch.deadline);
      getWorkflow.mockImplementation(async (key: string) => {
        if (key !== id) throw new Error("Workflow not found");
        return running;
      });
      await expect(
        runPromptResearch(params.promptResearch, customer, id),
      ).rejects.toMatchObject({ code: "UPSTREAM_UNAVAILABLE" });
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
    await researchAiPrompts(input, customer);
    const { id } = start.mock.calls[0][0];
    getWorkflow.mockResolvedValue(running);
    expect((await poll()).stage).toBe("researching");
    await setCached(`prompt-research-count:${id}`, 3);
    expect((await poll()).stage).toBe("collecting");
    for (let i = 0; i < 3; i++)
      await setCached(`prompt-research-answer:${id}:${i}`, {
        question: `Which tool supports workflow ${i}?`,
        answer: "OpenSEO",
        sources: [
          { domain: "openseo.so", url: "https://openseo.so", title: null },
        ],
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
    expect(setCached).toHaveBeenNthCalledWith(
      1,
      expect.any(String),
      expect.objectContaining({ id: "prompt-research" }),
      expect.any(Number),
    );
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({ id: "prompt-research-next" }),
    );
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
      .mockResolvedValueOnce({
        partial: false,
        answers: [
          {
            question: "Which seo tool is free?",
            answer: "OpenSEO",
            sources: [
              { url: "https://openseo.so", domain: "openseo.so", title: null },
            ],
          },
        ],
      });
    const result = await researchAiPrompts(input, customer);

    expect(fetchAiTrackingLiveAnswer).not.toHaveBeenCalled();
    expect(generateText).not.toHaveBeenCalled();
    expect(result.prompts[0].text).toBe("Which seo tool is free?");
  });
});

describe("listAiResearchKeywords", () => {
  it("lists setup keywords, then tracker topics except General, without a provider call", async () => {
    getTracker.mockResolvedValue({
      topics: ["Backlinks", "General", "SEO tool"],
    });
    listResearchKeywords.mockResolvedValue(["Rank tracker", "seo tool"]);

    const result = await listAiResearchKeywords({ projectId: "project" });

    expect(result).toEqual({
      keywords: ["rank tracker", "seo tool", "backlinks"],
      trackedTopics: ["backlinks", "seo tool"],
    });
  });
});

describe("updateAiResearchKeywords", () => {
  it("swaps saved keywords whatever their case, keeping the rest in order", async () => {
    getTracker.mockResolvedValue({ topics: [] });
    listResearchKeywords.mockResolvedValue([
      "Fitness studio",
      "Rank tracker",
      "pilates",
    ]);

    await updateAiResearchKeywords({
      projectId: "project",
      remove: ["fitness  STUDIO"],
      add: ["Reformer pilates", "Pilates"],
    });

    expect(replaceResearchKeywords).toHaveBeenCalledWith("project", [
      "Reformer pilates",
      "Pilates",
      "Rank tracker",
    ]);
  });
});
