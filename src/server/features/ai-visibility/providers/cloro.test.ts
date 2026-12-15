import { beforeEach, expect, it, vi } from "vitest";
import { customer } from "../services/aiVisibilityTestFixtures";
import { cloroLiveAnswers, postCloroAnswers, readCloroAnswer } from "./cloro";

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
    key === "CLORO_API_KEY" ? "test" : undefined,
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
  billing.reserveUsageCredits.mockResolvedValue({
    holds: [{ lockId: "lock" }],
    refusedCalls: [],
  });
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
  expect(billing.settleUsageCredits).toHaveBeenCalledWith(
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

it("backs off only the answer refused for concurrency on its original hold", async () => {
  const success = { success: true, result: { text: "OpenSEO" } };
  request
    .mockResolvedValueOnce(Response.json(success))
    .mockResolvedValueOnce(
      Response.json(
        { error: { code: "CONCURRENCY_LIMIT_EXCEEDED" } },
        { status: 429 },
      ),
    )
    .mockResolvedValueOnce(Response.json(success));
  vi.useFakeTimers();
  try {
    const batch = cloroLiveAnswers(customer, market, [
      { engine: "chatgpt", prompt },
      { engine: "gemini", prompt },
    ]);
    await vi.runAllTimersAsync();
    expect(await batch).toMatchObject([
      { status: "fulfilled" },
      { status: "fulfilled" },
    ]);
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      "https://api.cloro.dev/v1/monitor/chatgpt",
      "https://api.cloro.dev/v1/monitor/gemini",
      "https://api.cloro.dev/v1/monitor/gemini",
    ]);
    expect(billing.reserveUsageCredits).toHaveBeenCalledTimes(2);
    expect(billing.settleUsageCredits).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it("matches a partial Gemini submission by index and reads its terminal charge without another post", async () => {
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
        credits: { creditsCharged: 0 },
        response: { text: "OpenSEO" },
      }),
    );
  const batch = await postCloroAnswers(customer, market, {
    engine: "gemini",
    tasks: [
      { tag: "a", prompt },
      { tag: "b", prompt: "Best rank tracker?" },
    ],
  });
  expect(batch.tasks).toMatchObject([{ tag: "b", taskId: "receipt" }]);
  expect(firstRequestBody()).toMatchObject([
    { taskType: "GEMINI" },
    { taskType: "GEMINI" },
  ]);
  expect(billing.settleUsageCredits).not.toHaveBeenCalled();
  expect(batch.hold).toMatchObject({ creditFeature: "ai_prompt_responses" });
  const answer = await readCloroAnswer({
    engine: "gemini",
    taskId: batch.tasks[0].taskId,
  });
  expect(answer).toMatchObject({
    status: "completed",
    answer: { answerMarkdown: "OpenSEO" },
    costUsd: 0,
  });
  expect(request.mock.calls[1][1]?.method).toBe("GET");
});
