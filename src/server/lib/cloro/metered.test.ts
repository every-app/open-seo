import { beforeEach, describe, expect, it, vi } from "vitest";
import { CLORO_USD_PER_CREDIT } from "./pricing";
import { estimateCloroRankCheckCredits } from "@/server/lib/cloro/serp";
import {
  fetchCloroLiveSerpsBatch,
  postCloroRankCheckTasksOnHold,
  settleCloroHold,
} from "@/server/lib/cloro/metered";

const mocks = vi.hoisted(() => ({
  isHostedServerAuthMode: vi.fn<() => Promise<boolean>>(),
  getOptionalEnvValue: vi.fn<(name: string) => Promise<string | undefined>>(),
  getOrCreateOrganizationCustomer: vi.fn(),
  reserveUsageCredits: vi.fn(),
  settleUsageCredits: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({
  env: {},
  waitUntil: vi.fn(),
}));

vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: mocks.isHostedServerAuthMode,
  getOptionalEnvValue: mocks.getOptionalEnvValue,
}));

vi.mock("@/server/billing/subscription", () => ({
  getOrCreateOrganizationCustomer: mocks.getOrCreateOrganizationCustomer,
  reserveUsageCredits: mocks.reserveUsageCredits,
  settleUsageCredits: mocks.settleUsageCredits,
}));

const customer = {
  organizationId: "org_1",
  userId: "user_1",
  userEmail: "user@example.com",
  projectId: "proj_1",
};

beforeEach(() => {
  mocks.isHostedServerAuthMode.mockResolvedValue(true);
  mocks.getOptionalEnvValue.mockImplementation(async (name) =>
    name === "CLORO_API_KEY" ? "cloro-test-key" : undefined,
  );
  mocks.getOrCreateOrganizationCustomer.mockResolvedValue({ id: "org_1" });
  mocks.settleUsageCredits.mockResolvedValue(undefined);
});

describe("cloro SERP metering", () => {
  it("retries a live SERP after a gateway timeout and a busy response on one hold", async () => {
    mocks.reserveUsageCredits.mockResolvedValueOnce({
      holds: [{ lockId: "live", callIndexes: [0] }],
      refusedCalls: [],
    });
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response("Gateway timeout", {
          status: 524,
          headers: { "Retry-After": "3" },
        }),
      )
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: "CONCURRENCY_LIMIT_EXCEEDED" } },
          { status: 429, headers: { "Retry-After": "3" } },
        ),
      )
      .mockResolvedValueOnce(
        Response.json(
          { success: true, result: { organicResults: [] } },
          { headers: { "X-Credits-Charged": "5" } },
        ),
      );
    vi.stubGlobal("fetch", request);
    vi.useFakeTimers();
    try {
      const results = fetchCloroLiveSerpsBatch(customer, [
        { keyword: "seo", locationCode: 2840, languageCode: "en" },
      ]);
      await vi.advanceTimersByTimeAsync(2999);
      expect(request).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(3000);
      expect(request).toHaveBeenCalledTimes(2);
      await vi.runAllTimersAsync();
      expect(await results).toEqual([{ status: "fulfilled", value: [] }]);
      expect(request).toHaveBeenCalledTimes(3);
      expect(request.mock.calls[2][1]?.signal).toBe(
        request.mock.calls[0][1]?.signal,
      );
      expect(mocks.reserveUsageCredits).toHaveBeenCalledOnce();
      expect(mocks.settleUsageCredits).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          costs: [
            expect.objectContaining({ costUsd: 5 * CLORO_USD_PER_CREDIT }),
          ],
        }),
      );
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it.each([true, false])(
    "allows five minutes for an interactive Google search (hosted: %s)",
    async (hosted) => {
      mocks.isHostedServerAuthMode.mockResolvedValue(hosted);
      if (hosted) {
        mocks.reserveUsageCredits.mockResolvedValueOnce({
          holds: [{ lockId: "live", callIndexes: [0] }],
          refusedCalls: [],
        });
      }
      const timeout = vi.spyOn(AbortSignal, "timeout");
      vi.stubGlobal("fetch", async () =>
        Response.json({ success: true, result: { organicResults: [] } }),
      );

      const [result] = await fetchCloroLiveSerpsBatch(customer, [
        { keyword: "seo", locationCode: 2840, languageCode: "en" },
      ]);

      expect(result.status).toBe("fulfilled");
      expect(timeout).toHaveBeenCalledExactlyOnceWith(300_000);
    },
  );

  it("settles each live SERP call independently as it finishes and releases failed holds", async () => {
    mocks.reserveUsageCredits
      .mockResolvedValueOnce({
        holds: [
          {
            lockId: "lock_fast",
            featureId: "usage_credits",
            estimatedCredits: 3,
            callIndexes: [0],
          },
        ],
        refusedCalls: [],
      })
      .mockResolvedValueOnce({
        holds: [
          {
            lockId: "lock_slow",
            featureId: "usage_credits",
            estimatedCredits: 3,
            callIndexes: [0],
          },
        ],
        refusedCalls: [],
      })
      .mockResolvedValueOnce({
        holds: [],
        refusedCalls: [0],
      });

    let resolveSlow!: (res: Response) => void;
    const slowResponse = new Promise<Response>((resolve) => {
      resolveSlow = resolve;
    });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            result: {
              organicResults: [
                { position: 1, title: "Hit", link: "https://example.com" },
              ],
            },
          }),
          { status: 200, headers: { "x-credits-charged": "5" } },
        ),
      )
      .mockReturnValueOnce(slowResponse);
    vi.stubGlobal("fetch", fetchMock);

    const onBilled = vi.fn();
    const batchPromise = fetchCloroLiveSerpsBatch(
      customer,
      [
        { keyword: "fast", locationCode: 2840, languageCode: "en", depth: 10 },
        { keyword: "slow", locationCode: 2840, languageCode: "en", depth: 10 },
        {
          keyword: "refused",
          locationCode: 2840,
          languageCode: "en",
          depth: 10,
        },
      ],
      onBilled,
    );

    // Fast call settles immediately even while the slow sibling is still in flight.
    await vi.waitFor(() => {
      expect(mocks.settleUsageCredits).toHaveBeenCalledTimes(1);
    });
    expect(mocks.settleUsageCredits.mock.calls[0]?.[0]).toMatchObject({
      provider: "cloro",
      creditFeature: "keyword_research",
      hold: { lockId: "lock_fast" },
      costs: [
        {
          path: ["cloro", "v1", "monitor", "google"],
          costUsd: 5 * CLORO_USD_PER_CREDIT,
        },
      ],
    });

    resolveSlow(new Response("boom", { status: 400 }));
    const settled = await batchPromise;
    expect(onBilled.mock.calls).toEqual([[5 * CLORO_USD_PER_CREDIT]]);

    expect(settled[0]).toEqual({
      status: "fulfilled",
      value: [
        expect.objectContaining({ type: "organic", domain: "example.com" }),
      ],
    });
    expect(settled[1].status).toBe("rejected");
    expect(settled[2]).toMatchObject({
      status: "rejected",
      reason: { code: "INSUFFICIENT_CREDITS" },
    });
    expect(mocks.settleUsageCredits).toHaveBeenCalledTimes(2);
    expect(mocks.settleUsageCredits.mock.calls[1]?.[0]).toMatchObject({
      provider: "cloro",
      hold: { lockId: "lock_slow" },
      costs: [],
    });
  });

  it.each(["HTTP error", "interrupted body"])(
    "releases a failed live SERP request even with a charge header (%s)",
    async (failure) => {
      mocks.reserveUsageCredits.mockResolvedValueOnce({
        holds: [{ lockId: "live", callIndexes: [0] }],
        refusedCalls: [],
      });
      const headers = { "x-credits-charged": "5" };
      const request = vi.fn(async () => {
        if (failure === "HTTP error")
          return Response.json({}, { status: 500, headers });
        const stream = new ReadableStream({
          start(controller) {
            controller.error(new DOMException("Timed out", "TimeoutError"));
          },
        });
        return new Response(stream, { headers });
      });
      vi.stubGlobal("fetch", request);
      const [result] = await fetchCloroLiveSerpsBatch(customer, [
        { keyword: "seo", locationCode: 2840, languageCode: "en" },
      ]);
      expect(request).toHaveBeenCalledOnce();
      expect(result.status).toBe("rejected");
      expect(mocks.settleUsageCredits).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ provider: "cloro", costs: [] }),
      );
    },
  );

  it("releases the rank check hold on an HTTP failure with a charge header", async () => {
    mocks.reserveUsageCredits.mockResolvedValueOnce({
      holds: [{ lockId: "rank", callIndexes: [0] }],
      refusedCalls: [],
    });
    vi.stubGlobal("fetch", async () =>
      Response.json(
        {},
        {
          status: 500,
          headers: { "x-credits-charged": "5" },
        },
      ),
    );
    await expect(
      postCloroRankCheckTasksOnHold(customer, {
        tasks: [{ keyword: "alpha", keywordId: "kw-1", device: "desktop" }],
        locationCode: 2840,
        languageCode: "en",
        depth: 20,
      }),
    ).rejects.toMatchObject({ code: "UPSTREAM_UNAVAILABLE" });
    expect(mocks.settleUsageCredits).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ provider: "cloro", costs: [] }),
    );
  });

  it("holds batch rank checks on submission, tags tasks with holdLockId, and settles on terminal costs", async () => {
    const hold = {
      lockId: "lock_rc",
      featureId: "usage_credits" as const,
      estimatedCredits: 4,
      callIndexes: [0],
    };
    mocks.reserveUsageCredits.mockResolvedValue({
      holds: [hold],
      refusedCalls: [],
    });
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({
          success: true,
          summary: { total: 1, succeeded: 1, failed: 0 },
          results: [
            {
              success: true,
              index: 0,
              task: { id: "cloro-rc-1", status: "QUEUED" },
              credits: { creditsToCharge: 5, creditsCharged: null },
            },
          ],
        }),
      ),
    );

    const posted = await postCloroRankCheckTasksOnHold(customer, {
      tasks: [{ keyword: "alpha", keywordId: "kw-1", device: "desktop" }],
      locationCode: 2840,
      languageCode: "en",
      depth: 20,
    });

    expect(posted.tasks).toEqual([
      expect.objectContaining({
        taskId: "cloro-rc-1",
        provider: "cloro",
        holdLockId: "lock_rc",
      }),
    ]);
    expect(mocks.settleUsageCredits).not.toHaveBeenCalled();

    if (!posted.hold) throw new Error("Expected open Cloro hold");
    await settleCloroHold(customer, posted.hold, [5 * CLORO_USD_PER_CREDIT, 0]);
    expect(mocks.settleUsageCredits).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "cloro",
        creditFeature: "rank_tracking",
        costs: [
          {
            path: ["cloro", "v1", "async", "task", "batch"],
            costUsd: 5 * CLORO_USD_PER_CREDIT,
          },
        ],
      }),
    );

    // Zero billed cost (e.g. failed tasks) releases the hold with empty costs.
    await settleCloroHold(customer, posted.hold, [0]);
    expect(mocks.settleUsageCredits).toHaveBeenLastCalledWith(
      expect.objectContaining({
        provider: "cloro",
        costs: [],
      }),
    );
  });

  it("covers a late first result that splits retries into 49 tasks and one", () => {
    // 60 OpenSEO credits for 50 tasks, 59 and 2 for the retries, 2 for URLs.
    expect(estimateCloroRankCheckCredits(50, "desktop", 10).costCredits).toBe(
      123,
    );
  });

  it("allows two reads and one URL conversion after rounding each batch", () => {
    expect(estimateCloroRankCheckCredits(1, "desktop", 10).costCredits).toBe(6);
    expect(estimateCloroRankCheckCredits(1, "desktop", 50).costCredits).toBe(
      12,
    );
  });
});
