import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { consumeScheduledCloro, type CloroJob } from "./scheduled";
import { postCloroRankCheckTasks, fetchCloroRankCheckTaskResult } from "./serp";
import { CLORO_USD_PER_CREDIT } from "./pricing";
import { submitSearch } from "@/server/features/ai-visibility/providers/search";
import { customer } from "@/server/features/ai-visibility/services/aiVisibilityTestFixtures";

const { sendBatch, get, put } = vi.hoisted(() => ({
  sendBatch: vi.fn<(messages: { body: CloroJob }[]) => Promise<void>>(),
  get: vi.fn(),
  put: vi.fn<(key: string, value: string) => Promise<void>>(),
}));
vi.mock("cloudflare:workers", () => ({
  env: { SCHEDULED_CLORO: { sendBatch }, KV: { get, put } },
}));
vi.mock("@/server/lib/provider-access", () => ({
  getCloroFetch: async () => fetch,
}));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: async () => true,
}));
const billing = vi.hoisted(() => ({
  getOrCreateOrganizationCustomer: async () => ({ id: "org" }),
  reserveUsageCredits: vi.fn(async () => ({
    holds: [{ lockId: "lock" }],
    refusedCalls: [],
  })),
  settleUsageCredits: vi.fn(),
}));
vi.mock("@/server/billing/subscription", () => billing);
const request = vi.fn<typeof fetch>();
const input = {
  locationCode: 2840,
  languageCode: "en",
  depth: 10,
  tasks: [{ keywordId: "k", keyword: "open seo", device: "desktop" as const }],
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", request);
  request.mockRejectedValue(new Error("Unexpected Cloro request"));
  get.mockResolvedValue(null);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("leaves a manual rank check on the direct provider path", async () => {
  request.mockResolvedValueOnce(
    Response.json({
      success: true,
      results: [{ index: 0, success: true, task: { id: "direct" } }],
    }),
  );
  const { data } = await postCloroRankCheckTasks(input);
  expect(data[0].taskId).toBe("direct");
  expect(sendBatch).not.toHaveBeenCalled();
});

it("keeps one AI hold and the same IDs after an uncertain queue send", async () => {
  sendBatch
    .mockRejectedValueOnce(new Error("lost acknowledgement"))
    .mockResolvedValueOnce(undefined);
  const batch = await submitSearch(
    "run",
    customer,
    { locationCode: 2840, languageCode: "en", provider: "cloro" },
    {
      engine: "gemini",
      tasks: [
        { tag: "a", prompt: "Best SEO tools?" },
        { tag: "b", prompt: "Best rank tracker?" },
      ],
    },
  );
  const [first, retry] = sendBatch.mock.calls;
  expect(retry).toEqual(first);
  expect(batch.pending).toMatchObject([
    { tag: "a", taskId: first[0][0].body.key },
    { tag: "b", taskId: first[0][1].body.key },
  ]);
  expect(batch.hold?.hold.lockId).toBe("lock");
  expect(billing.reserveUsageCredits).toHaveBeenCalledTimes(1);
  expect(billing.settleUsageCredits).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

function completedTask() {
  return Response.json({
    task: { id: "original", status: "COMPLETED" },
    credits: { creditsCharged: 3 },
    response: { organicResults: [] },
  });
}

it("holds the consumer through completion after recovering a lost receipt", async () => {
  const { data } = await postCloroRankCheckTasks({ ...input, scheduled: true });
  const rank = { ...data[0], targetDomain: "openseo.so" };
  const job = sendBatch.mock.calls[0][0][0].body;
  expect(await fetchCloroRankCheckTaskResult(rank)).toEqual({
    status: "pending",
  });
  expect(request).not.toHaveBeenCalled();
  const deadline = Number(job.key.split(":")[1]);
  vi.setSystemTime(deadline - 1000);
  request.mockRejectedValueOnce(new Error("response lost"));
  await expect(
    consumeScheduledCloro({ body: job, attempts: 1 }, env.KV),
  ).rejects.toThrow("response lost");
  request
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        results: [
          {
            success: false,
            index: 0,
            error: {
              code: "RESOURCE_ALREADY_EXISTS",
              details: { taskId: "original" },
            },
          },
        ],
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ task: { id: "original", status: "PROCESSING" } }),
    )
    .mockResolvedValueOnce(completedTask())
    .mockResolvedValueOnce(completedTask());
  const ack = vi.fn();
  // Ten 60s POST timeouts and ten 60s redelivery delays before the last try.
  vi.setSystemTime(Date.now() + 20 * 60_000);
  expect(await fetchCloroRankCheckTaskResult(rank)).toEqual({
    status: "pending",
  });
  const delivery = consumeScheduledCloro(
    { body: job, attempts: 11 },
    env.KV,
  ).then(ack);
  await vi.advanceTimersToNextTimerAsync();
  expect(ack).not.toHaveBeenCalled();
  await vi.advanceTimersToNextTimerAsync();
  await delivery;
  expect(request.mock.calls[1][1]?.body).toBe(request.mock.calls[0][1]?.body);
  expect(request.mock.calls[1][1]?.body).toContain(rank.taskId);
  expect(put.mock.calls[0][0]).toBe(rank.taskId);
  get.mockResolvedValue(JSON.parse(put.mock.calls[0][1]));
  expect(await fetchCloroRankCheckTaskResult(rank)).toMatchObject({
    status: "completed",
    costUsd: 3 * CLORO_USD_PER_CREDIT,
  });
  expect(request.mock.calls.at(-1)?.[0]).toBe(
    "https://api.cloro.dev/v1/async/task/original",
  );
});

it("retries a saved receipt if Cloro still reports queued at the polling deadline", async () => {
  await postCloroRankCheckTasks({ ...input, scheduled: true });
  const { body } = sendBatch.mock.calls[0][0][0];
  get.mockResolvedValue({ taskId: "original" });
  request.mockImplementation(async () =>
    Response.json({ task: { id: "original", status: "QUEUED" } }),
  );
  const retry = expect(
    consumeScheduledCloro({ body, attempts: 1 }, env.KV),
  ).rejects.toThrow("still pending");
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  await retry;
  expect(put).not.toHaveBeenCalled();
});
