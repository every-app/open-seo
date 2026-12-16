import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chooseSerpProvider,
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

  it("falls back to DataForSEO in rank check plan when Cloro's deeper-page cost exceeds an approved maxCostCredits", async () => {
    mocks.envValues.CLORO_API_KEY = "cloro-key";
    mocks.envValues.SERP_PROVIDER = "cloro";

    // Depth 30, 10 keywords: DataForSEO worst case = 54 credits, Cloro = 56.
    const keywords = Array.from({ length: 10 }, (_, i) => `seo ${i}`);
    await expect(
      resolveRankCheckSerpPlan({
        keywords,
        locationCode: 2840,
        devices: "desktop",
        serpDepth: 30,
        maxCostCredits: 54,
      }),
    ).resolves.toEqual({ serpProvider: "dataforseo", costCredits: 54 });

    await expect(
      resolveRankCheckSerpPlan({
        keywords,
        locationCode: 2840,
        devices: "desktop",
        serpDepth: 30,
      }),
    ).resolves.toEqual({ serpProvider: "cloro", costCredits: 56 });
  });
});
