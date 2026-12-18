import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chooseSerpProvider,
  getSerpPricing,
  quoteRankCheck,
  resolveRankCheckSerpPlan,
} from "@/server/lib/serp-provider";

const mocks = vi.hoisted(() => ({
  envValues: {} as Record<string, string | undefined>,
  flags: null as { getNumberValue: ReturnType<typeof vi.fn> } | null,
}));

vi.mock("cloudflare:workers", () => ({
  get env() {
    return mocks.flags ? { FLAGS: mocks.flags } : {};
  },
}));

vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: vi.fn(async (name: string) => mocks.envValues[name]),
}));

describe("chooseSerpProvider", () => {
  beforeEach(() => {
    mocks.envValues = {};
    mocks.flags = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("stays on DataForSEO when CLORO_API_KEY is unset even if Flagship or SERP_PROVIDER asks for Cloro", async () => {
    mocks.flags = { getNumberValue: vi.fn(async () => 100) };
    mocks.envValues.SERP_PROVIDER = "cloro";

    await expect(chooseSerpProvider({ locationCode: 2840 })).resolves.toBe(
      "dataforseo",
    );
    expect(mocks.flags.getNumberValue).not.toHaveBeenCalled();
  });

  it("stays on DataForSEO for legacy sub-country numeric location codes", async () => {
    mocks.envValues.CLORO_API_KEY = "cloro-key";
    mocks.flags = { getNumberValue: vi.fn(async () => 100) };

    await expect(chooseSerpProvider({ locationCode: 1023191 })).resolves.toBe(
      "dataforseo",
    );
    expect(mocks.flags.getNumberValue).not.toHaveBeenCalled();
  });

  it("routes by Flagship percentage in hosted production", async () => {
    mocks.envValues.CLORO_API_KEY = "cloro-key";
    const getNumberValue = vi.fn<() => Promise<number>>();
    mocks.flags = { getNumberValue };

    getNumberValue.mockResolvedValue(0);
    await expect(chooseSerpProvider({ locationCode: 2840 })).resolves.toBe(
      "dataforseo",
    );

    getNumberValue.mockResolvedValue(100);
    await expect(chooseSerpProvider({ locationCode: 2840 })).resolves.toBe(
      "cloro",
    );

    getNumberValue.mockResolvedValue(25);
    const random = vi.spyOn(Math, "random");
    random.mockReturnValue(0.24);
    await expect(chooseSerpProvider({ locationCode: 2840 })).resolves.toBe(
      "cloro",
    );
    random.mockReturnValue(0.25);
    await expect(chooseSerpProvider({ locationCode: 2840 })).resolves.toBe(
      "dataforseo",
    );
  });

  it("defaults to DataForSEO when Flagship throws or returns a non-finite number", async () => {
    mocks.envValues.CLORO_API_KEY = "cloro-key";
    const getNumberValue = vi.fn<() => Promise<number>>();
    mocks.flags = { getNumberValue };

    getNumberValue.mockRejectedValueOnce(new Error("flagship down"));
    await expect(chooseSerpProvider()).resolves.toBe("dataforseo");

    getNumberValue.mockResolvedValueOnce(Number.NaN);
    await expect(chooseSerpProvider()).resolves.toBe("dataforseo");
  });

  it("uses SERP_PROVIDER=cloro outside hosted production only when CLORO_API_KEY is also set", async () => {
    mocks.envValues.CLORO_API_KEY = "cloro-key";
    await expect(chooseSerpProvider()).resolves.toBe("dataforseo");

    mocks.envValues.SERP_PROVIDER = "cloro";
    await expect(chooseSerpProvider()).resolves.toBe("cloro");

    mocks.envValues.SERP_PROVIDER = "dataforseo";
    await expect(chooseSerpProvider()).resolves.toBe("dataforseo");
  });

  it.each([
    // DataForSEO costs more at depth 10, Cloro at depth 30.
    [0, 30, 25, 25],
    [50, 10, 13, 17],
    [5, 30, 25, 27],
    [100, 10, 13, 13],
    [100, 30, 27, 27],
  ])(
    "prices the selected provider and eligible maximum at %i%% Cloro and depth %i",
    async (percent, serpDepth, next, scheduled) => {
      mocks.envValues.CLORO_API_KEY = "cloro-key";
      mocks.flags = { getNumberValue: vi.fn(async () => percent) };
      const config = {
        id: "config_1",
        lastCheckedAt: null,
        locationCode: 2840,
        devices: "both" as const,
        serpDepth,
      };
      const keywords = ["seo", "audit"];
      const plan = await resolveRankCheckSerpPlan(config, keywords);
      await expect(getSerpPricing(config)).resolves.toBe(plan.pricing);
      expect(plan).toMatchObject({ costCredits: next, costUsd: next / 1000 });
      expect(quoteRankCheck(plan.pricing, keywords, config).costCredits).toBe(
        scheduled,
      );
    },
  );

  it("routes and prices deep checks on DataForSEO even at 100% Cloro", async () => {
    mocks.envValues.CLORO_API_KEY = "cloro-key";
    mocks.flags = { getNumberValue: vi.fn(async () => 100) };
    const config = {
      id: "config_1",
      lastCheckedAt: null,
      locationCode: 2840,
      devices: "mobile" as const,
      serpDepth: 100,
    };
    await expect(
      resolveRankCheckSerpPlan(config, ["seo"]),
    ).resolves.toMatchObject({
      serpProvider: "dataforseo",
      pricing: "dataforseo",
      costCredits: 16,
    });
    await expect(getSerpPricing(config)).resolves.toBe("dataforseo");
    await expect(
      chooseSerpProvider({ locationCode: 2840, depth: 30 }),
    ).resolves.toBe("cloro");
    await expect(
      chooseSerpProvider({ locationCode: 2840, depth: 40 }),
    ).resolves.toBe("dataforseo");
  });

  it("uses the same draw until the tracker runs, and honors an approved ceiling", async () => {
    mocks.envValues.CLORO_API_KEY = "cloro-key";
    mocks.flags = { getNumberValue: vi.fn(async () => 50) };
    const config = {
      id: "config_1",
      lastCheckedAt: null,
      locationCode: 2840,
      devices: "both" as const,
      serpDepth: 30,
    };
    const keywords = ["seo", "audit"];
    const first = await resolveRankCheckSerpPlan(config, keywords);
    expect(first).toMatchObject({ serpProvider: "cloro", costCredits: 27 });
    await expect(
      resolveRankCheckSerpPlan(config, keywords, 27),
    ).resolves.toEqual(first);
    await expect(
      resolveRankCheckSerpPlan(config, keywords, 25),
    ).resolves.toMatchObject({ serpProvider: "dataforseo", costCredits: 25 });
    await expect(
      resolveRankCheckSerpPlan(
        { ...config, lastCheckedAt: "2026-12-12" },
        keywords,
      ),
    ).resolves.toMatchObject({ serpProvider: "dataforseo", costCredits: 25 });
  });
});
