import { setImmediate } from "node:timers/promises";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CloroLiveSearch,
  cloroPost,
  getCloroTask,
} from "@/server/lib/cloro/client";
import { AppError } from "@/server/lib/errors";

const mocks = vi.hoisted(() => ({
  claim: vi.fn(),
  finish: vi.fn(),
  waitUntil: vi.fn<(work: Promise<unknown>) => void>(),
  getOptionalEnvValue: vi.fn<(name: string) => Promise<string | undefined>>(),
}));

vi.mock("cloudflare:workers", () => ({
  env: { CLORO_SLOTS: { getByName: () => mocks } },
  waitUntil: mocks.waitUntil,
}));

vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: mocks.getOptionalEnvValue,
}));

beforeEach(() => {
  mocks.claim.mockResolvedValue(true);
  mocks.finish.mockResolvedValue(undefined);
  mocks.getOptionalEnvValue.mockImplementation(async (name) =>
    name === "CLORO_API_KEY" ? "cloro-test-key" : undefined,
  );
});

describe("cloro HTTP client", () => {
  it("honors the search timeout even during a slow admission RPC", async () => {
    const controller = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    using request = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Unexpected POST"));
    let grant!: () => void;
    mocks.claim.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          grant = () => resolve(true);
          controller.abort();
        }),
    );
    await expect(
      cloroPost("/v1/monitor/google", {}, { timeoutMs: 500 }),
    ).rejects.toMatchObject({ name: "CloroTimeoutError" });
    grant();
    expect(mocks.finish).toHaveBeenCalledExactlyOnceWith(
      mocks.claim.mock.calls[0][0],
      0,
      false,
    );
    expect(request).not.toHaveBeenCalled();
  });

  it("returns a live timeout while retaining the slot in the background", async () => {
    using request = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new DOMException("Timed out", "TimeoutError"));
    mocks.finish.mockImplementationOnce(() => setImmediate());
    await expect(cloroPost("/v1/monitor/google", {})).rejects.toMatchObject({
      name: "CloroTimeoutError",
    });
    expect(request).toHaveBeenCalledOnce();
    expect(mocks.finish).toHaveBeenCalledExactlyOnceWith(
      mocks.claim.mock.calls[0][0],
      0,
      true,
    );
    expect(mocks.finish).not.toHaveResolved();
    expect(mocks.waitUntil).toHaveBeenCalledOnce();
    await mocks.waitUntil.mock.calls[0][0];
    expect(mocks.finish).toHaveResolved();
  });

  it("reports a disconnect to the owner of a reserved slot", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new DOMException("Timed out", "TimeoutError"),
    );
    const finishReservedSlot = vi.fn();
    await expect(
      cloroPost("/v1/monitor/chatgpt", {}, { finishReservedSlot }),
    ).rejects.toMatchObject({ name: "CloroTimeoutError" });
    expect(finishReservedSlot).toHaveBeenCalledExactlyOnceWith(true);
    expect(mocks.waitUntil).not.toHaveBeenCalled();
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it("reports failed retention without masking the transport error", async () => {
    const failure = new TypeError("Connection lost");
    vi.spyOn(globalThis, "fetch").mockRejectedValue(failure);
    const warn = vi.spyOn(console, "warn");
    mocks.finish.mockRejectedValueOnce(new Error("RPC failed"));
    await expect(cloroPost("/v1/monitor/google", {})).rejects.toBe(failure);
    await mocks.waitUntil.mock.calls[0][0];
    expect(warn).toHaveBeenCalledWith("cloro.retain-failed");
    expect(mocks.finish).toHaveBeenCalledOnce();
  });

  it("does not retain a research slot cancelled before dispatch", async () => {
    const finishReservedSlot = vi.fn();
    using request = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error());
    await expect(
      cloroPost(
        "/v1/monitor/chatgpt",
        {},
        {
          finishReservedSlot,
          signal: AbortSignal.abort(),
        },
      ),
    ).rejects.toMatchObject({ name: "CloroTimeoutError" });
    expect(request).not.toHaveBeenCalled();
    expect(finishReservedSlot).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("cancels a waiting monitor without sending it or blocking task reads", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}));
    vi.stubGlobal("fetch", request);
    mocks.claim.mockResolvedValue(false);
    try {
      const waiting = expect(
        cloroPost("/v1/monitor/chatgpt", {}, { signal: controller.signal }),
      ).rejects.toMatchObject({ name: "CloroTimeoutError" });
      await vi.advanceTimersByTimeAsync(1500);
      await getCloroTask("receipt");
      controller.abort();
      await waiting;
      expect(request).toHaveBeenCalledOnce();
      expect(request.mock.calls[0][1]?.method).toBe("GET");
      expect(mocks.claim).toHaveBeenCalledTimes(2);
      expect(mocks.finish).toHaveBeenCalledExactlyOnceWith(
        mocks.claim.mock.calls[0][0],
        0,
        false,
      );
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("allows only one server retry even across concurrency refusals", async () => {
    mocks.claim.mockResolvedValueOnce(false);
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 522 }))
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: "CONCURRENCY_LIMIT_EXCEEDED" } },
          { status: 429 },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 502 }));
    vi.stubGlobal("fetch", request);
    vi.useFakeTimers();
    try {
      const failure = cloroPost(
        "/v1/monitor/google",
        {},
        { retryFor: CloroLiveSearch.Serp },
      ).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(999);
      expect(request).not.toHaveBeenCalled();
      await vi.runAllTimersAsync();
      expect(await failure).toMatchObject({ details: { httpStatus: "502" } });
      expect(request).toHaveBeenCalledTimes(3);
      expect(mocks.claim).toHaveBeenCalledTimes(2);
      expect(mocks.claim.mock.calls[1]).toEqual(mocks.claim.mock.calls[0]);
      expect(mocks.finish).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("stops during backoff at the live deadline without another POST", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const post = vi.fn<typeof fetch>().mockImplementation(async () =>
      Response.json(
        { error: { code: "CONCURRENCY_LIMIT_EXCEEDED" } },
        {
          status: 429,
          headers: { "Retry-After": "3", "X-Credits-Charged": "0" },
        },
      ),
    );
    vi.stubGlobal("fetch", post);
    try {
      const result = expect(
        cloroPost("/v1/monitor/google", {}, { signal: controller.signal }),
      ).rejects.toMatchObject({ code: "RATE_LIMITED" });
      await vi.advanceTimersByTimeAsync(16_000);
      controller.abort();
      await result;
      await vi.runAllTimersAsync();
      expect(post).toHaveBeenCalledTimes(5);
      expect(mocks.finish).toHaveBeenCalledExactlyOnceWith(
        mocks.claim.mock.calls[0][0],
        0,
        false,
      );
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("retries GET on 5xx and leaves POST server retries off by default", async () => {
    const getMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("bad gateway", { status: 502 }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal("fetch", getMock);

    await expect(getCloroTask("t1")).resolves.toMatchObject({
      json: { ok: true },
    });
    expect(getMock).toHaveBeenCalledTimes(2);

    const postMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("server error", { status: 500 }));
    vi.stubGlobal("fetch", postMock);

    await expect(cloroPost("/v1/monitor/google", {})).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
    });
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it("classifies 400 validation, 403 account error without leaking Cloro copy, 429 rate limit, and timeouts", async () => {
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- existing nested helper
    const reply = (res: Response) =>
      vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(res));

    reply(
      Response.json(
        { error: { code: "VALIDATION_ERROR", message: "Unsupported country" } },
        { status: 400 },
      ),
    );
    await expect(cloroPost("/v1/monitor/google", {})).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Unsupported country",
    });

    reply(
      Response.json(
        { error: { code: "INSUFFICIENT_CREDITS", message: "Top up Cloro" } },
        { status: 403 },
      ),
    );
    const forbidden = await cloroPost("/v1/monitor/google", {}).catch(
      (error: unknown) => error,
    );
    expect(forbidden).toBeInstanceOf(AppError);
    expect(forbidden).toMatchObject({ code: "UPSTREAM_UNAVAILABLE" });
    expect(
      forbidden instanceof AppError ? forbidden.message : "",
    ).not.toContain("Cloro");

    reply(new Response("", { status: 429 }));
    await expect(getCloroTask("t1")).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });

    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockRejectedValue(
          Object.assign(new Error("aborted"), { name: "TimeoutError" }),
        ),
    );
    await expect(getCloroTask("t1")).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
      name: "CloroTimeoutError",
    });
    await expect(cloroPost("/v1/async/task/batch", [])).rejects.toMatchObject({
      name: "CloroTimeoutError",
    });
    expect(mocks.finish).toHaveBeenCalledTimes(2);
    expect(mocks.finish).not.toHaveBeenCalledWith(expect.any(String), 0, true);
  });
});
