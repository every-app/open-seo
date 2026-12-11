import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  listPrivacyAnalyticsSitesTool,
  setPrivacyAnalyticsConnectionTool,
} from "./privacy-analytics-tools";
import { makeToolContext, textContent } from "./tool-test-support";

const mocks = vi.hoisted(() => ({
  getAccessibleProject: vi.fn(),
  connect: vi.fn(),
  listSites: vi.fn(),
}));

vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: { getAccessibleProject: mocks.getAccessibleProject },
}));
vi.mock(
  "@/server/features/privacy-analytics/services/PrivacyAnalyticsService",
  () => ({
    PrivacyAnalyticsService: {
      connect: mocks.connect,
      listSites: mocks.listSites,
    },
  }),
);

const args = {
  projectId: "project_1",
  provider: "plausible" as const,
  baseUrl: "https://plausible.example",
  secret: "key-123",
  siteId: "example.com",
};

describe("privacy analytics connection tools", () => {
  beforeEach(() => {
    mocks.getAccessibleProject.mockResolvedValue({ id: "project_1" });
    mocks.connect.mockResolvedValue({ connected: true });
    mocks.listSites.mockResolvedValue({ sites: null });
  });

  it("connects through the service and never echoes the secret", async () => {
    const result = await setPrivacyAnalyticsConnectionTool.handler(
      args,
      makeToolContext(),
    );

    expect(mocks.connect).toHaveBeenCalledWith({ ...args, userId: "user_123" });
    expect(result.structuredContent).toMatchObject({ ok: true });
    expect(JSON.stringify(result)).not.toContain("key-123");
  });

  it("reports a failed test as a problem instead of saving", async () => {
    mocks.connect.mockResolvedValue({ problem: "Umami needs a username." });

    const result = await setPrivacyAnalyticsConnectionTool.handler(
      { ...args, provider: "umami" },
      makeToolContext(),
    );

    expect(result.structuredContent).toMatchObject({
      ok: false,
      problem: "Umami needs a username.",
    });
  });

  it("requires permission to manage integrations", async () => {
    await expect(
      setPrivacyAnalyticsConnectionTool.handler(
        args,
        makeToolContext({ role: "member" }),
      ),
    ).rejects.toThrow();
    expect(mocks.connect).not.toHaveBeenCalled();
  });

  it("tells the agent when Plausible has no Sites API", async () => {
    const result = await listPrivacyAnalyticsSitesTool.handler(
      {
        projectId: "project_1",
        provider: "plausible",
        baseUrl: args.baseUrl,
        secret: args.secret,
      },
      makeToolContext(),
    );

    expect(result.structuredContent).toEqual(
      expect.objectContaining({ ok: true, sites: null }),
    );
    expect(textContent(result)).toContain("no Sites API");
  });

  it("rejects an unknown provider and unexpected fields", () => {
    const schema = setPrivacyAnalyticsConnectionTool.config.inputSchema;
    expect(schema.safeParse({ ...args, provider: "matomo" }).success).toBe(
      false,
    );
    expect(schema.safeParse({ ...args, extra: 1 }).success).toBe(false);
  });
});
