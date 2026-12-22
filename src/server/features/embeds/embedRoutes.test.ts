import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMBED_TOKEN_PREFIX } from "@/shared/embeds";
import { runEmbedCall } from "@/server/features/embeds/embedRoutes";

const mocks = vi.hoisted(() => ({
  env: { AUTH_MODE: "hosted" },
  getLinkByToken: vi.fn(),
  getConfigs: vi.fn(),
  getKeywords: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: mocks.env }));
vi.mock("@/server/features/embeds/EmbedRepository", () => ({
  EmbedRepository: { getLinkByToken: mocks.getLinkByToken },
}));
vi.mock("@/server/features/rank-tracking/services/RankTrackingService", () => ({
  RankTrackingService: { getConfigs: mocks.getConfigs },
}));

vi.mock("@/server/features/keywords/services/research/saved-keywords", () => ({
  getSavedKeywords: mocks.getKeywords,
}));

const TOKEN = "e".repeat(32);

const LINK = {
  projectId: "project_1",
  domain: "example.com",
  archivedAt: null,
  role: "owner",
};

const call = (body: unknown, token = TOKEN) =>
  runEmbedCall(
    token,
    new Request(`https://app.example.com/e/${token}/data`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );

beforeEach(() => {
  mocks.getLinkByToken.mockResolvedValue(LINK);
  mocks.getConfigs.mockResolvedValue([]);
  mocks.getKeywords.mockResolvedValue({ rows: [], totalCount: 0, tags: [] });
});

describe("runEmbedCall", () => {
  it("reads data for the link's project, whatever project the request names", async () => {
    const response = await call({
      query: "trackers",
      input: { projectId: "someone_elses_project" },
    });

    expect(response.status).toBe(200);
    expect(mocks.getConfigs).toHaveBeenCalledWith("project_1", "example.com");
  });

  it.each(["keywords", "prompts", "visibility"])(
    "refuses %s on a link issued before the new reports",
    async (query) => {
      expect((await call({ query, input: {} })).status).toBe(404);
    },
  );

  it("uses the entire new token to authorize additional reports", async () => {
    const token = EMBED_TOKEN_PREFIX + TOKEN;
    expect((await call({ query: "keywords", input: {} }, token)).status).toBe(
      200,
    );
    expect(mocks.getLinkByToken).toHaveBeenCalledWith(token);
  });

  it("refuses tools the widgets don't use, such as paid research", async () => {
    const response = await call({
      query: "get_serp_results",
      input: { keywords: ["plumber"] },
    });

    expect(response.status).toBe(400);
  });

  it.each([
    ["leaves the organization", null],
    ["can no longer manage integrations", "member"],
  ])("stops answering once the link's creator %s", async (_case, role) => {
    mocks.getLinkByToken.mockResolvedValue({ ...LINK, role });

    const response = await call({ query: "trackers", input: {} });

    expect(response.status).toBe(404);
    expect(mocks.getConfigs).not.toHaveBeenCalled();
  });
});
