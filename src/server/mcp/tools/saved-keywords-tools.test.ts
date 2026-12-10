import { beforeEach, describe, expect, it, vi } from "vitest";
import { listSavedKeywordsTool } from "./list-saved-keywords";
import { saveKeywordsTool } from "./save-keywords";
import { makeToolContext, textContent } from "./tool-test-support";

const mocks = vi.hoisted(() => ({
  getAccessibleProject: vi.fn(),
  getSavedKeywords: vi.fn(),
  saveKeywords: vi.fn(),
  getRankTrackers: vi.fn(),
}));

vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: {
    getAccessibleProject: mocks.getAccessibleProject,
  },
}));

vi.mock("@/server/features/keywords/services/KeywordResearchService", () => ({
  KeywordResearchService: {
    getSavedKeywords: mocks.getSavedKeywords,
    saveKeywords: mocks.saveKeywords,
  },
}));

vi.mock("@/server/features/rank-tracking/services/RankTrackingService", () => ({
  RankTrackingService: { getConfigs: mocks.getRankTrackers },
}));

const toolContext = makeToolContext();

describe("saved keyword MCP tools", () => {
  beforeEach(() => {
    mocks.getAccessibleProject.mockResolvedValue({
      id: "project_1",
      locationCode: 2840,
      languageCode: "en",
    });
    mocks.getRankTrackers.mockResolvedValue([]);
  });

  // Appending is the default: a replace default would silently wipe the
  // user's existing tags on every save.
  it("passes tags and metrics through save_keywords, appending tags by default", async () => {
    mocks.saveKeywords.mockResolvedValue({
      success: true,
      savedKeywordIds: ["saved_1"],
    });
    const metrics = [
      {
        keyword: "technical seo",
        searchVolume: 120,
        keywordDifficulty: 18,
        cpc: 2.5,
        competition: 0.42,
        intent: "commercial" as const,
        monthlySearches: [{ year: 2026, month: 8, searchVolume: 120 }],
      },
    ];

    const result = await saveKeywordsTool.handler(
      {
        projectId: "project_1",
        keywords: ["technical seo"],
        tags: ["Content"],
        metrics,
      },
      toolContext,
    );

    expect(mocks.saveKeywords).toHaveBeenCalledWith({
      organizationId: "org_123",
      projectId: "project_1",
      keywords: ["technical seo"],
      tags: ["Content"],
      metrics,
      tagMode: "append",
      locationCode: 2840,
      languageCode: "en",
    });
    expect(result.structuredContent).toMatchObject({
      savedCount: 1,
      tags: ["Content"],
      tagMode: "append",
    });
  });

  // The link brings a hosted agent's user to the saved list; Sam (clientId
  // null) already runs inside the app.
  it.each([
    {
      clientId: "client_123",
      line: "Saved to your OpenSEO project: https://open-seo.test/p/project_1/saved?utm_content=saved_result",
    },
    { clientId: null, line: null },
  ])(
    "ends save_keywords with the saved list's link for clientId $clientId",
    async ({ clientId, line }) => {
      const result = await saveKeywordsTool.handler(
        { projectId: "project_1", keywords: ["technical seo"] },
        makeToolContext({ clientId }),
      );

      const lastLine = textContent(result).split("\n").at(-1);
      if (line) expect(lastLine).toBe(line);
      else expect(lastLine).not.toContain("Saved to your OpenSEO project");
    },
  );

  it("rejects replace mode without replacement tags before saving", async () => {
    await expect(() =>
      saveKeywordsTool.handler(
        {
          projectId: "project_1",
          keywords: ["semrush alternative"],
          tagMode: "replace",
        },
        toolContext,
      ),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Replacement tags are required when tagMode is replace.",
    });
    expect(mocks.saveKeywords).not.toHaveBeenCalled();
  });

  it("filters list_saved_keywords by search and tag names", async () => {
    mocks.getSavedKeywords.mockResolvedValue({
      totalCount: 1,
      tags: [
        {
          id: "tag_1",
          name: "Content",
          normalizedName: "content",
          keywordCount: 1,
        },
      ],
      rows: [
        {
          id: "saved_1",
          keyword: "technical seo",
          searchVolume: 120,
          keywordDifficulty: 18,
          cpc: 2.5,
          tags: [{ id: "tag_1", name: "Content", normalizedName: "content" }],
        },
      ],
    });

    const result = await listSavedKeywordsTool.handler(
      {
        projectId: "project_1",
        search: "technical",
        tags: ["Content"],
        limit: 50,
      },
      toolContext,
    );

    expect(mocks.getSavedKeywords).toHaveBeenCalledWith({
      projectId: "project_1",
      search: "technical",
      tagNames: ["Content"],
      page: 1,
      pageSize: 50,
      sort: "createdAt",
      order: "desc",
    });
    expect(result.structuredContent).toMatchObject({
      totalCount: 1,
      rows: [{ keyword: "technical seo", tags: ["Content"] }],
      tags: [{ name: "Content", keywordCount: 1 }],
    });
    // remove_saved_keywords takes these ids, so both channels must carry them.
    expect(result.structuredContent?.rows?.[0]).toHaveProperty("id", "saved_1");
    expect(textContent(result)).toContain("id:saved_1");
  });

  it("says a filter matched nothing instead of that no keywords are saved", async () => {
    mocks.getSavedKeywords.mockResolvedValue({
      totalCount: 0,
      tags: [],
      rows: [],
    });

    const result = await listSavedKeywordsTool.handler(
      { projectId: "project_1", tags: ["Content"] },
      toolContext,
    );

    expect(textContent(result)).toContain("match this search or tag filter");
    expect(textContent(result)).not.toContain("No saved keywords yet");
  });
});
