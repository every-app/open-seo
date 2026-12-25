import { beforeEach, expect, it, vi } from "vitest";
import { customer } from "../services/aiVisibilityTestFixtures";
import { cloroAiUsd } from "@/server/lib/cloro/pricing";
import { AI_RECORD_COST_USD } from "@/shared/ai-visibility";
import { creditsForProviderUsd } from "@/shared/billing";
import { searchLive, submitSearch } from "./search";
import { cloroLiveAnswers, readCloroAnswer } from "./cloro";

const billing = vi.hoisted(() => ({
  reserveUsageCredits: vi.fn(),
  settleUsageCredits: vi.fn(),
  getOrCreateOrganizationCustomer: async () => ({ id: "org" }),
}));
vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/billing/subscription", () => billing);
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: async () => true,
  getOptionalEnvValue: async (key: string) =>
    key === "CLORO_API_KEY" || key === "DATAFORSEO_API_KEY"
      ? "test"
      : undefined,
  getRequiredEnvValue: async () => "test",
}));

const market = { locationCode: 2840, languageCode: "es" };
const prompt = "Best SEO tools?";
const request = vi.fn<typeof fetch>();
function firstRequestBody(): unknown {
  const body = request.mock.calls[0][1]?.body;
  if (typeof body !== "string") throw new Error("Expected JSON body");
  return JSON.parse(body);
}

beforeEach(() => {
  vi.stubGlobal("fetch", request);
  billing.reserveUsageCredits.mockImplementation(
    async ({ callCredits }: { callCredits: number[] }) => ({
      holds: [{ lockId: "lock", callIndexes: callCredits.map((_, i) => i) }],
      refusedCalls: [],
    }),
  );
});

it("asks ChatGPT without forcing search and keeps only cited sources", async () => {
  request.mockResolvedValueOnce(
    Response.json(
      {
        success: true,
        result: {
          markdown: "Try OpenSEO [1](https://openseo.so/)",
          sources: [
            { url: "https://openseo.so/?utm_source=chatgpt", label: "OpenSEO" },
            { url: "https://other.example/", footnote: true },
          ],
        },
      },
      { headers: { "X-Credits-Charged": "6" } },
    ),
  );
  const results = await cloroLiveAnswers(customer, market, [
    { engine: "chatgpt", prompt },
  ]);
  expect(request.mock.calls[0][0]).toBe(
    "https://api.cloro.dev/v1/monitor/chatgpt",
  );
  expect(firstRequestBody()).toEqual({
    prompt,
    country: "US",
    include: { markdown: true },
    disableWebSearch: true,
  });
  expect(results).toMatchObject([
    {
      status: "fulfilled",
      value: {
        answer: {
          citations: [{ url: "https://openseo.so/", title: "OpenSEO" }],
        },
      },
    },
  ]);
  expect(billing.settleUsageCredits.mock.calls[0][0]).toMatchObject({
    provider: "cloro",
    creditFeature: "ai_prompt_responses",
    costs: [{ costUsd: 6 * 0.00031 }],
  });
});

it("keeps a Google page without an overview when a sibling AI Mode call times out", async () => {
  request
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        result: { knowledgeGraph: { title: "OpenSEO" } },
      }),
    )
    .mockRejectedValueOnce(new DOMException("Timed out", "TimeoutError"));
  const results = await cloroLiveAnswers(customer, market, [
    { engine: "google_ai_overview", prompt },
    { engine: "google_ai_mode", prompt },
  ]);
  expect(request).toHaveBeenCalledTimes(2);
  expect(firstRequestBody()).toEqual({
    query: prompt,
    country: "US",
    hl: "es",
    include: { aioverview: { markdown: true } },
  });
  expect(request.mock.calls[1][0]).toBe(
    "https://api.cloro.dev/v1/monitor/aimode",
  );
  expect(results).toMatchObject([
    {
      status: "fulfilled",
      value: { answer: { answerMarkdown: null, citations: [] } },
    },
    { status: "rejected" },
  ]);
  expect(billing.settleUsageCredits).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ costs: [] }),
  );
});

it("keeps AI Mode shopping titles and stores in the answer", async () => {
  request.mockResolvedValueOnce(
    Response.json({
      task: { id: "receipt", status: "COMPLETED" },
      credits: { creditsCharged: 4 },
      response: {
        markdown: "Try these",
        shoppingCards: [{ title: "Headphones", store: "Example Store" }],
      },
    }),
  );
  const result = await readCloroAnswer({
    engine: "google_ai_mode",
    taskId: "receipt",
  });
  if (result.status !== "completed") throw new Error("Missing AI Mode answer");
  expect(result.answer.answerText).toContain("Headphones · Example Store");
});

it("retries only the affected answer after a concurrency refusal and a gateway timeout on one hold", async () => {
  const success = { success: true, result: { text: "OpenSEO" } };
  const busy = { error: { code: "CONCURRENCY_LIMIT_EXCEEDED" } };
  request
    .mockResolvedValueOnce(Response.json(success))
    .mockResolvedValueOnce(Response.json(busy, { status: 429 }))
    .mockResolvedValueOnce(new Response(null, { status: 524 }))
    .mockResolvedValueOnce(
      Response.json(success, { headers: { "X-Credits-Charged": "6" } }),
    );
  vi.useFakeTimers();
  try {
    const save = vi.fn();
    const batch = searchLive(
      {
        runId: "run",
        customer,
        market: { ...market, provider: "cloro" },
        attempt: 1,
      },
      [
        { tag: "a", engine: "chatgpt", prompt },
        { tag: "b", engine: "gemini", prompt },
      ],
      save,
    );
    await vi.runAllTimersAsync();
    expect(await batch).toBeUndefined();
    expect(save.mock.calls).toMatchObject([
      [{ tag: "a" }, { status: "completed" }],
      [{ tag: "b" }, { status: "completed" }],
    ]);
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      "https://api.cloro.dev/v1/monitor/chatgpt",
      "https://api.cloro.dev/v1/monitor/gemini",
      "https://api.cloro.dev/v1/monitor/gemini",
      "https://api.cloro.dev/v1/monitor/gemini",
    ]);
    expect(billing.reserveUsageCredits).toHaveBeenCalledOnce();
    expect(billing.settleUsageCredits.mock.calls).toMatchObject([
      [{ costs: [{ costUsd: 6 * 0.00031 }] }],
    ]);
  } finally {
    vi.useRealTimers();
  }
});

it("settles a failed live batch and retries only the uncharged prompt", async () => {
  billing.reserveUsageCredits.mockResolvedValueOnce({
    holds: [{ lockId: "lock", callIndexes: [0, 1] }],
    refusedCalls: [],
  });
  for (const cost of [0.002, 0])
    request.mockResolvedValueOnce(
      Response.json({
        status_code: 20000,
        tasks: [{ status_code: 50000, cost }],
      }),
    );
  const save = vi.fn();
  const retry = await searchLive(
    { runId: "run", customer, market, attempt: 1 },
    [
      { tag: "a", engine: "chatgpt", prompt },
      { tag: "b", engine: "gemini", prompt },
    ],
    save,
  );

  expect(retry).toEqual([{ tag: "b", engine: "gemini", prompt, attempts: 1 }]);
  expect(save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ tag: "a" }),
    expect.objectContaining({ status: "failed", code: "UPSTREAM_UNAVAILABLE" }),
  );
  expect(billing.settleUsageCredits).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      costs: [expect.objectContaining({ costUsd: 0.002 })],
    }),
  );
});

it.each([0, undefined])(
  "matches a partial Gemini submission by index and ignores the quote when creditsCharged is %s",
  async (creditsCharged) => {
    request
      .mockResolvedValueOnce(
        Response.json({
          success: true,
          results: [
            {
              success: true,
              index: 1,
              task: { id: "receipt" },
              credits: { creditsToCharge: 4 },
            },
            { success: false, index: 0 },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          task: { id: "receipt", status: "COMPLETED" },
          credits: { creditsToCharge: 4, creditsCharged },
          response: { text: "OpenSEO" },
        }),
      );
    const selected = { ...market, provider: "cloro" } as const;
    const batch = await submitSearch("run", customer, selected, {
      engine: "gemini",
      tasks: [
        { tag: "a", prompt },
        { tag: "b", prompt: "Best rank tracker?" },
      ],
    });
    expect(batch.pending).toMatchObject([{ tag: "b", taskId: "receipt" }]);
    expect(firstRequestBody()).toMatchObject([
      { taskType: "GEMINI" },
      { taskType: "GEMINI" },
    ]);
    expect(billing.settleUsageCredits).not.toHaveBeenCalled();
    expect(batch.hold).toMatchObject({ creditFeature: "ai_prompt_responses" });
    const answer = await readCloroAnswer(batch.pending[0]);
    expect(answer).toMatchObject({
      status: "completed",
      answer: { answerMarkdown: "OpenSEO" },
      costUsd: 0,
    });
    expect(request.mock.calls[1][1]?.method).toBe("GET");
  },
);

it.each(["cloro", "dataforseo"] as const)(
  "settles a charged %s HTTP failure without a receipt or retry",
  async (provider) => {
    request.mockResolvedValueOnce(
      provider === "cloro"
        ? Response.json(
            {},
            { status: 500, headers: { "X-Credits-Charged": "4" } },
          )
        : Response.json({ status_code: 50000, cost: 0.0012 }, { status: 500 }),
    );
    const result = await submitSearch(
      "run",
      customer,
      { ...market, provider },
      {
        engine: "chatgpt",
        tasks: [{ tag: "a", prompt }],
      },
    );
    expect(result.retry).toBeUndefined();
    expect(result.hold).toBeNull();
    expect(billing.settleUsageCredits).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        costs: [
          expect.objectContaining({
            costUsd: provider === "cloro" ? 0.00124 : 0.0012,
          }),
        ],
      }),
    );
  },
);

it("keeps the full DataForSEO charge and retries only free rejections", async () => {
  request.mockResolvedValueOnce(
    Response.json({
      status_code: 20000,
      cost: 0.0012,
      tasks: [
        { status_code: 50000, cost: 0.0012, data: { tag: "a" } },
        { status_code: 50000, cost: 0, data: { tag: "b" } },
      ],
    }),
  );
  const result = await submitSearch("run", customer, market, {
    engine: "chatgpt",
    tasks: [
      { tag: "a", prompt },
      { tag: "b", prompt },
    ],
  });
  expect(result.retry?.tasks.map((task) => task.tag)).toEqual(["b"]);
  expect(result.hold?.postedCostUsd).toBe(0.0012);
});

it.each([
  { provider: "cloro", legacy: true },
  { provider: "cloro", legacy: false },
  { provider: "dataforseo", legacy: false },
] as const)(
  "retries $provider on the original reservation and billing terms (legacy $legacy)",
  async ({ provider, legacy }) => {
    const unit =
      provider === "cloro"
        ? cloroAiUsd("chatgpt", "queued")
        : AI_RECORD_COST_USD;
    let balance = creditsForProviderUsd(2 * unit);
    billing.reserveUsageCredits.mockImplementation(
      async ({ callCredits: [cost] }: { callCredits: number[] }) => {
        if (cost > balance) throw new Error("Insufficient credits");
        balance -= cost;
        return {
          holds: [{ lockId: "original", estimatedCredits: cost }],
          refusedCalls: [],
        };
      },
    );
    const accepted = (id: string) =>
      provider === "cloro"
        ? {
            index: 0,
            success: true,
            task: { id },
            credits: { creditsToCharge: 4 },
          }
        : { id, status_code: 20100, cost: unit, data: { tag: id } };
    const rejected =
      provider === "cloro"
        ? { index: 1, success: false, error: { code: "UPSTREAM_ERROR" } }
        : { status_code: 50000, data: { tag: "b" } };
    for (const results of [[accepted("a"), rejected], [accepted("b")]])
      request.mockResolvedValueOnce(
        Response.json(
          provider === "cloro"
            ? { success: true, results }
            : { status_code: 20000, tasks: results },
        ),
      );
    const selected = { ...market, provider };
    const { hold, retry } = await submitSearch("run", customer, selected, {
      engine: "chatgpt",
      tasks: [
        { tag: "a", prompt },
        { tag: "b", prompt: "Second prompt" },
      ],
    });
    if (!hold || !retry) throw new Error("Expected a partial post");
    expect(balance).toBe(0);
    vi.useFakeTimers();
    try {
      const saved = legacy ? { ...hold, postedCostUsd: undefined } : hold;
      const posting = submitSearch("run", customer, selected, retry, saved);
      await vi.runAllTimersAsync();
      const second = await posting;
      expect(second.pending.map((task) => task.tag)).toEqual(["b"]);
      expect(second.hold?.hold.lockId).toBe("original");
      expect(billing.reserveUsageCredits).toHaveBeenCalledOnce();
      expect(billing.settleUsageCredits).not.toHaveBeenCalled();
      if (provider === "cloro") {
        expect(second.hold?.tasks[0].costUsd).toBe(legacy ? 0.00124 : 0);
        request.mockResolvedValueOnce(
          Response.json({
            task: { id: "b", status: "COMPLETED" },
            credits: { creditsToCharge: 4 },
            response: { text: "OpenSEO" },
          }),
        );
        const answer = await readCloroAnswer(second.pending[0]);
        expect(answer).toMatchObject({
          status: "completed",
          costUsd: legacy ? 0.00124 : 0,
        });
      }
    } finally {
      vi.useRealTimers();
    }
  },
);
