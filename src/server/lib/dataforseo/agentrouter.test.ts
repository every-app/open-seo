import { afterEach, expect, it, vi } from "vitest";
import { dataforseoGet, dataforseoPost } from "./core";

vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async (name: string) =>
    name === "AGENTROUTER_API_KEY" ? "router-key" : undefined,
  getRequiredEnvValue: () => {
    throw new Error("unexpected direct credential");
  },
}));

afterEach(() => vi.unstubAllGlobals());

it("sends the original task array and returns the native queue receipt in one request", async () => {
  const tasks = [
    { keyword: "coffee", tag: "first" },
    { keyword: "tea", tag: "second" },
  ];
  const receipt = {
    status_code: 20000,
    cost: 0.0006,
    tasks: [
      { id: "a", status_code: 20100, cost: 0.0006 },
      { status_code: 40501, cost: 0 },
    ],
  };
  const mock = vi.fn<typeof fetch>().mockResolvedValue(Response.json(receipt));
  vi.stubGlobal("fetch", mock);
  expect(
    await dataforseoPost("/v3/serp/google/organic/task_post", tasks),
  ).toEqual(receipt);
  expect(mock).toHaveBeenCalledTimes(1);
  const [url, init] = mock.mock.calls[0];
  expect(url).toBe(
    "https://api.agentrouter.to/providers/dataforseo/v3/serp/google/organic/task_post",
  );
  expect(new Headers(init?.headers).get("Authorization")).toBe(
    "Bearer router-key",
  );
  expect(new Headers(init?.headers).get("Accept-Encoding")).toBe("gzip");
  expect(init?.body).toBe(JSON.stringify(tasks));
});

it("keeps sandbox location probes off the production API", async () => {
  const mock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", mock);
  await expect(
    dataforseoGet("/v3/serp/google/locations/us", {
      baseUrl: "https://sandbox.dataforseo.com",
    }),
  ).rejects.toThrow(/AgentRouter/);
  expect(mock).not.toHaveBeenCalled();
});

it("reuses the submission key after an unmarked 502 and starts a new key for the next lookup", async () => {
  const mock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 502 }))
    .mockImplementation(() => Promise.resolve(Response.json({ tasks: [] })));
  vi.stubGlobal("fetch", mock);
  const lookup = () =>
    dataforseoPost("/v3/backlinks/summary/live", [{ target: "example.com" }]);
  await lookup();
  await lookup();
  const keys = mock.mock.calls.map(([, init]) =>
    new Headers(init?.headers).get("Idempotency-Key"),
  );
  expect(keys).toHaveLength(3);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});
