import { describe, expect, it, vi } from "vitest";
import {
  listAiResearchKeywords,
  updateAiResearchKeywords,
} from "./aiPromptResearch";

const { getTracker, listResearchKeywords, replaceResearchKeywords } =
  vi.hoisted(() => ({
    getTracker: vi.fn(),
    listResearchKeywords: vi.fn(),
    replaceResearchKeywords: vi.fn(),
  }));
vi.mock("cloudflare:workers", () => ({ env: {}, waitUntil: vi.fn() }));
vi.mock("./aiVisibilityState", () => ({ getTracker }));
vi.mock("../repositories/AiVisibilityRepository", () => ({
  AiVisibilityRepository: { listResearchKeywords, replaceResearchKeywords },
}));

describe("listAiResearchKeywords", () => {
  it("lists setup keywords, then tracker topics except General, without a provider call", async () => {
    getTracker.mockResolvedValue({
      topics: ["Backlinks", "General", "SEO tool"],
    });
    listResearchKeywords.mockResolvedValue(["Rank tracker", "seo tool"]);

    const result = await listAiResearchKeywords({ projectId: "project" });

    expect(result).toEqual({
      keywords: ["rank tracker", "seo tool", "backlinks"],
      trackedTopics: ["backlinks", "seo tool"],
    });
  });
});

describe("updateAiResearchKeywords", () => {
  it("swaps saved keywords whatever their case, keeping the rest in order", async () => {
    getTracker.mockResolvedValue({ topics: [] });
    listResearchKeywords.mockResolvedValue([
      "Fitness studio",
      "Rank tracker",
      "pilates",
    ]);

    await updateAiResearchKeywords({
      projectId: "project",
      remove: ["fitness  STUDIO"],
      add: ["Reformer pilates", "Pilates"],
    });

    expect(replaceResearchKeywords).toHaveBeenCalledWith("project", [
      "Reformer pilates",
      "Pilates",
      "Rank tracker",
    ]);
  });
});
