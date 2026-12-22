import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/lib/runtime-env", () => ({
  // AUTH_MODE unset: the deployment holds the DataForSEO key.
  getOptionalEnvValue: vi.fn(async () => undefined),
  getRequiredEnvValue: vi.fn(async () => "encoded-credentials"),
}));

import { dataforseoGet, dataforseoPost } from "@/server/lib/dataforseo/core";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("DataForSEO transport", () => {
  it("stops waiting when the original deadline expires", async () => {
    const request = vi.fn<typeof fetch>(async () =>
      Response.json({ status_code: 40209 }, { status: 429 }),
    );
    vi.stubGlobal("fetch", request);
    const controller = new AbortController();
    vi.useFakeTimers();
    try {
      const result = dataforseoPost(
        "/v3/serp/google/organic/live/advanced",
        [{ keyword: "seo" }],
        {
          signal: controller.signal,
          retryLimits: true,
        },
      );
      await vi.advanceTimersByTimeAsync(500);
      controller.abort();
      await expect(result).rejects.toMatchObject({ code: "RATE_LIMITED" });
      expect(request).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("times failed provider requests without logging task ids or input", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockRejectedValue(new Error("private search")),
    );
    await expect(
      dataforseoGet(
        "/v3/serp/google/organic/task_get/advanced/private-id?query=private",
      ),
    ).rejects.toThrow("private search");
    expect(info.mock.calls[0]?.[1]).toMatchObject({
      event: "search.timing",
      stage: "provider",
      operation: "/v3/serp/google/organic/task_get",
      outcome: "threw",
    });
    expect(JSON.stringify(info.mock.calls)).not.toContain("private");
    info.mockRestore();
  });

  it("logs the failing operation without the receipt, query or provider message", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const envelope = { status_code: 50000, status_message: "private query" };
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(Response.json(envelope)),
    );

    const path = "/v3/serp/google/organic/task_get";
    await expect(
      dataforseoGet(`${path}/advanced/private-id?query=private`),
    ).resolves.toEqual(envelope);
    const event = "dataforseo.upstream-response-failed";
    expect(warn.mock.calls).toEqual([[event, { event, path, status: 50000 }]]);
  });

  it("retries a transient 5xx on idempotent reads and returns the parsed envelope", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("upstream failure", { status: 503 }))
      .mockResolvedValueOnce(Response.json({ status_code: 20000, tasks: [] }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      dataforseoPost("/v3/backlinks/summary/live", []),
    ).resolves.toEqual({ status_code: 20000, tasks: [] });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.dataforseo.com/v3/backlinks/summary/live");
    expect(new Headers(init?.headers).get("Authorization")).toBe(
      "Basic encoded-credentials",
    );
    expect(new Headers(init?.headers).get("Accept-Encoding")).toBe("gzip");
  });

  it("routes through DATAFORSEO_BASE_URL when the deployment holds its own key", async () => {
    const env = vi.mocked(getOptionalEnvValue);
    env.mockImplementation(async (name: string) => {
      if (name === "DATAFORSEO_API_KEY") return "encoded-credentials";
      if (name === "DATAFORSEO_BASE_URL") return "https://proxy.example.com/";
      return undefined;
    });
    try {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockImplementation(async () =>
          Response.json({ status_code: 20000, tasks: [] }),
        );
      vi.stubGlobal("fetch", fetchMock);

      await dataforseoGet("/v3/backlinks/summary/live");
      expect(fetchMock.mock.calls[0]?.[0]).toBe(
        "https://proxy.example.com/v3/backlinks/summary/live",
      );

      // An explicit per-call baseUrl (the sandbox host) still wins.
      await dataforseoGet("/v3/backlinks/summary/live", {
        baseUrl: "https://sandbox.dataforseo.com",
      });
      expect(fetchMock.mock.calls[1]?.[0]).toBe(
        "https://sandbox.dataforseo.com/v3/backlinks/summary/live",
      );
    } finally {
      env.mockResolvedValue(undefined);
    }
  });

  // The Docker edition's runtime hands the body over still gzipped because we
  // set Accept-Encoding ourselves; parsing it raw failed every call.
  it("inflates a body the runtime left gzipped", async () => {
    const envelope = { status_code: 20000, tasks: [] };
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(gzipSync(JSON.stringify(envelope)), {
          headers: { "Content-Encoding": "gzip" },
        }),
      ),
    );

    await expect(
      dataforseoPost("/v3/backlinks/summary/live", []),
    ).resolves.toEqual(envelope);
  });

  // An unverified account answers with HTTP 403 (status_code 40104). Left as
  // INTERNAL_ERROR it reached self-hosters as "an unexpected error occurred".
  it("maps a 403 to DATAFORSEO_AUTH_FAILED", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json({ status_code: 40104 }, { status: 403 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      dataforseoPost("/v3/backlinks/summary/live", []),
    ).rejects.toMatchObject({ code: "DATAFORSEO_AUTH_FAILED" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  // The request-deadline abort arrives as a bare DOMException. Left unclassified
  // it escapes as an anonymous INTERNAL_ERROR; retrying it would replay a call
  // DataForSEO may already have billed. Both names are reachable: the shared
  // budget aborts with TimeoutError, Lighthouse's own controller with AbortError.
  it.each(["TimeoutError", "AbortError"])(
    "maps a %s abort to UPSTREAM_UNAVAILABLE without retrying",
    async (name) => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockRejectedValue(new DOMException("aborted", name));
      vi.stubGlobal("fetch", fetchMock);

      await expect(
        dataforseoPost("/v3/serp/google/organic/live/advanced", []),
      ).rejects.toMatchObject({
        code: "UPSTREAM_UNAVAILABLE",
        name: "DataForSEOTimeoutError",
      });
      expect(fetchMock).toHaveBeenCalledOnce();
    },
  );

  // Seen in production: headers arrive in time, then the deadline aborts
  // while the body is still streaming in.
  it("maps a timeout while reading the body to UPSTREAM_UNAVAILABLE", async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.error(new DOMException("aborted", "TimeoutError"));
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(new Response(body)),
    );

    await expect(
      dataforseoPost("/v3/dataforseo_labs/google/ranked_keywords/live", []),
    ).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
      name: "DataForSEOTimeoutError",
    });
  });
});
