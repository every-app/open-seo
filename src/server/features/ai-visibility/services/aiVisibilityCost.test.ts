import { beforeEach, describe, expect, it, vi } from "vitest";
import { aiCostForAnswers, aiProvider } from "./aiVisibilityCost";
vi.mock("cloudflare:workers", () => ({ env: {} }));
const settings = vi.hoisted(() => new Map<string, string>());
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async (key: string) => settings.get(key),
}));
vi.mock("../repositories/AiVisibilityRepository", () => ({
  AiVisibilityRepository: {},
}));
vi.mock("./aiVisibilityMutation", () => ({}));
const market = { projectId: "project", locationCode: 2840, languageCode: "en" };
beforeEach(() => {
  settings.clear();
  settings.set("CLORO_API_KEY", "test");
});
describe("AI collection estimates", () => {
  it("requires a separate AI opt-in and keeps unsupported markets on DataForSEO", async () => {
    settings.set("SERP_PROVIDER", "cloro");
    await expect(aiProvider(["gemini"], market, "live")).resolves.toBe(
      "dataforseo",
    );
    settings.set("AI_VISIBILITY_PROVIDER", "cloro");
    await expect(aiProvider(["gemini"], market, "live")).resolves.toBe("cloro");
    await expect(
      aiProvider(["gemini"], { ...market, locationCode: 2156 }, "queued"),
    ).resolves.toBe("dataforseo");
  });

  it("preserves a non-default language on country-only monitors", async () => {
    settings.set("AI_VISIBILITY_PROVIDER", "cloro");
    const spanish = { ...market, languageCode: "es" };
    await expect(
      aiProvider(["chatgpt", "google_ai_mode"], spanish, "live"),
    ).resolves.toBe("dataforseo");
    await expect(
      aiProvider(["google_ai_mode"], spanish, "queued"),
    ).resolves.toBe("cloro");
  });

  it("quotes Cloro rates while keeping model API answers on DataForSEO", () => {
    const engines = [
      "chatgpt",
      "gemini",
      "google_ai_overview",
      "google_ai_mode",
      "claude",
      "perplexity",
    ] as const;
    expect(aiCostForAnswers(engines, 1, false, "queued", "cloro").costUsd).toBe(
      0.22558,
    );
    expect(aiCostForAnswers(engines, 1, false, "live", "cloro").costUsd).toBe(
      0.22806,
    );
  });

  it("quotes hosted markup and credit rounding per provider call", () => {
    expect(aiCostForAnswers(["chatgpt"], 12, true, "queued")).toEqual({
      providerCostUsd: 0.0144,
      costCredits: 19,
      costUsd: 0.019,
    });
    expect(aiCostForAnswers([], 0, true, "queued")).toEqual({
      providerCostUsd: 0,
      costCredits: 0,
      costUsd: 0,
    });
  });
  it("rounds each engine's batch and its last prompt independently", () => {
    const engines = ["chatgpt", "gemini"] as const;
    expect(
      aiCostForAnswers(engines, 101, true, "queued", "cloro").costCredits,
    ).toBe(362);
    expect(
      aiCostForAnswers(engines, 101, true, "queued", "dataforseo").costCredits,
    ).toBe(312);
  });
  it("quotes live answers for manual runs at the live price", () => {
    expect(
      aiCostForAnswers(["chatgpt"], 3, false, "live").providerCostUsd,
    ).toBe(0.012);
  });
  it("quotes self-hosted provider cost without markup or credits", () => {
    expect(aiCostForAnswers(["chatgpt"], 3, false, "queued")).toEqual({
      providerCostUsd: 0.0036,
      costCredits: 0,
      costUsd: 0.0036,
    });
  });
  it("prices Claude and Perplexity at model API rates on every run", () => {
    for (const mode of ["queued", "live"] as const)
      expect(
        aiCostForAnswers(["claude", "perplexity"], 1, false, mode)
          .providerCostUsd,
      ).toBe(0.22);
  });
});
