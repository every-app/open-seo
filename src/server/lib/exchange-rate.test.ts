import { beforeEach, expect, it, vi } from "vitest";
import { getRatesPerUsd } from "./exchange-rate";

const kv = vi.hoisted(() => new Map<string, string>());
vi.mock("cloudflare:workers", () => ({
  env: {
    KV: {
      get: async (key: string) => {
        const value = kv.get(key);
        return value == null ? null : (JSON.parse(value) as unknown);
      },
      put: async (key: string, value: string) => void kv.set(key, value),
    },
  },
}));

const fetchMock = vi.fn<typeof fetch>();
const RATES = { EUR: 0.9, GBP: 0.8, AUD: 1.5 };

beforeEach(() => {
  kv.clear();
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue(Response.json({ rates: RATES }));
});

it("keeps the last rates when the rate source fails after they go stale", async () => {
  vi.useFakeTimers();
  expect(await getRatesPerUsd()).toEqual(RATES);

  vi.advanceTimersByTime(24 * 60 * 60 * 1000);
  fetchMock.mockResolvedValue(new Response("down", { status: 503 }));
  expect(await getRatesPerUsd()).toEqual(RATES);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  vi.useRealTimers();
});

it("refreshes rates stored with a fetch time in the future", async () => {
  kv.set(
    "exchange-rates:usd",
    JSON.stringify({
      rates: { EUR: 9, GBP: 9, AUD: 9 },
      fetchedAt: Date.now() + 365 * 24 * 60 * 60 * 1000,
    }),
  );
  expect(await getRatesPerUsd()).toEqual(RATES);
});
