import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CloroLiveSearch,
  cloroPost,
  getCloroTask,
} from "@/server/lib/cloro/client";
import { AppError } from "@/server/lib/errors";

const mocks = vi.hoisted(() => ({
  getOptionalEnvValue: vi.fn<(name: string) => Promise<string | undefined>>(),
}));

vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: mocks.getOptionalEnvValue,
}));

beforeEach(() => {
  mocks.getOptionalEnvValue.mockImplementation(async (name) =>
    name === "CLORO_API_KEY" ? "cloro-test-key" : undefined,
  );
});

describe("cloro HTTP client", () => {
  it("allows only one server retry even across concurrency refusals", async () => {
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
      await vi.runAllTimersAsync();
      expect(await failure).toMatchObject({ details: { httpStatus: "502" } });
      expect(request).toHaveBeenCalledTimes(3);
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
  });
});
