import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { mozCall } from "@/server/lib/moz/core";
import { AppError } from "@/server/lib/errors";

const { getOptionalEnvValue } = vi.hoisted(() => ({
  getOptionalEnvValue: vi.fn<() => Promise<string | undefined>>(),
}));

vi.mock("@/server/lib/runtime-env", () => ({ getOptionalEnvValue }));

const resultSchema = z.object({ ok: z.boolean() });
const oneRow = z.object({}).transform(() => 1);

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each(["connect", "read"])("sanitizes a Moz %s failure", async (phase) => {
  getOptionalEnvValue.mockResolvedValue("token");
  const failure = new TypeError("private network details");
  vi.stubGlobal("fetch", async () => {
    if (phase === "connect") throw failure;
    return new Response(
      new ReadableStream({ start: (controller) => controller.error(failure) }),
    );
  });

  const method = "data.site.metrics.fetch";
  await expect(mozCall(method, {}, resultSchema, oneRow)).rejects.toMatchObject(
    {
      code: "UPSTREAM_UNAVAILABLE",
      message: "Moz request failed.",
      details: { provider: "moz", providerPath: method },
    },
  );
});

async function codeOf(response: Response, data: Record<string, unknown> = {}) {
  getOptionalEnvValue.mockResolvedValue("token");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
  try {
    await mozCall("data.site.metrics.fetch", data, resultSchema, oneRow);
  } catch (error) {
    return error instanceof AppError ? error.code : error;
  }
  return "no error";
}

// Moz answers a failed method with a JSON-RPC error envelope on a non-2xx
// status; the documented codes decide what the user sees.
it.each([
  [{ code: -32670, message: "Insufficient quota" }, 403, "MOZ_QUOTA_EXHAUSTED"],
  [{ code: -32651, message: "Auth failed" }, 401, "MOZ_AUTH_FAILED"],
  [
    { code: -32652, message: "Query must be a valid url" },
    400,
    "VALIDATION_ERROR",
  ],
  [{ code: -32658, message: "Rate limited" }, 429, "RATE_LIMITED"],
  [{ code: -32650, message: "Internal error" }, 500, "UPSTREAM_UNAVAILABLE"],
  [
    { code: -32653, message: "Could not be completed" },
    400,
    "VALIDATION_ERROR",
  ],
  [{ code: -32601, message: "Action not found" }, 400, "INTERNAL_ERROR"],
])("maps Moz error %j to %s", async (error, status, expected) => {
  expect(await codeOf(Response.json({ error }, { status }))).toBe(expected);
});

// -32650 is both Moz's documented edge block (HTTP 429) and its answer to an
// unknown page token (HTTP 500); only the status tells them apart.
it("reads -32650 on a cursor request as an expired cursor only on HTTP 500", async () => {
  const cursor = { offset: { token: "stale" } };
  expect(
    await codeOf(
      Response.json({ error: { code: -32650 } }, { status: 500 }),
      cursor,
    ),
  ).toBe("MOZ_CURSOR_EXPIRED");
  expect(
    await codeOf(
      Response.json({ error: { code: -32650 } }, { status: 429 }),
      cursor,
    ),
  ).toBe("RATE_LIMITED");
});

it("treats a gateway failure without a JSON-RPC envelope as a provider outage", async () => {
  expect(await codeOf(new Response("bad gateway", { status: 503 }))).toBe(
    "UPSTREAM_UNAVAILABLE",
  );
});

it("stops reading a response over the size cap", async () => {
  const huge = new Response("x".repeat(2 * 1024 * 1024 + 1));
  expect(await codeOf(huge)).toBe("UPSTREAM_UNAVAILABLE");
});

it("rejects a result that does not match the method schema", async () => {
  getOptionalEnvValue.mockResolvedValue("token");
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ result: { links: [{}, {}] } })),
  );
  await expect(
    mozCall("data.site.link.list", {}, resultSchema, oneRow),
  ).rejects.toMatchObject({
    code: "INTERNAL_ERROR",
  });
});

it("fails closed without a token and never calls Moz", async () => {
  getOptionalEnvValue.mockResolvedValue(undefined);
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  await expect(
    mozCall("data.site.metrics.fetch", {}, resultSchema, oneRow),
  ).rejects.toMatchObject({ code: "MOZ_AUTH_FAILED" });
  expect(fetchMock).not.toHaveBeenCalled();
});

it("sends the token header and a JSON-RPC envelope and returns the parsed result", async () => {
  getOptionalEnvValue.mockResolvedValue("token");
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ result: { ok: true } }));
  vi.stubGlobal("fetch", fetchMock);
  const result = await mozCall(
    "data.site.metrics.fetch",
    { site_query: { query: "example.com", scope: "domain" } },
    resultSchema,
    oneRow,
  );
  expect(result.data).toEqual({ ok: true });
  const init = fetchMock.mock.calls[0]?.[1];
  expect(init?.redirect).toBe("manual");
  expect(new Headers(init?.headers).get("x-moz-token")).toBe("token");
  const body = init?.body;
  expect(JSON.parse(typeof body === "string" ? body : "{}")).toMatchObject({
    jsonrpc: "2.0",
    method: "data.site.metrics.fetch",
    params: { data: { site_query: { query: "example.com", scope: "domain" } } },
  });
});
