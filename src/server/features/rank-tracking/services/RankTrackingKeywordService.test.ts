import { beforeEach, describe, expect, it, vi } from "vitest";
import { RankTrackingService } from "./RankTrackingService";

const mocks = vi.hoisted(() => ({
  getConfigById: vi.fn(),
  getConfigByProjectDomainMarket: vi.fn(),
  getConfigsForProject: vi.fn(),
  createConfig: vi.fn(),
  createConfigWithKeywords: vi.fn(),
  updateConfig: vi.fn(),
  reactivateConfigWithKeywords: vi.fn(),
  getKeywordsForConfig: vi.fn(),
  isHostedServerAuthMode: vi.fn(),
  getPaidPlanId: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: { RANK_CHECK_WORKFLOW: {} } }));
vi.mock(
  "@/server/features/rank-tracking/repositories/RankTrackingRepository",
  () => ({ RankTrackingRepository: mocks }),
);
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: () => Promise.resolve(undefined),
  getRequiredEnvValue: () => Promise.resolve("basic-key"),
  isHostedServerAuthMode: mocks.isHostedServerAuthMode,
}));
vi.mock("@/server/billing/subscription", () => ({
  customerHasPaidPlan: vi.fn(),
  getPaidPlanId: mocks.getPaidPlanId,
}));
vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: vi.fn(),
  fetchKeywordMetricsForList: vi.fn(),
}));

const sourceConfig = {
  id: "config_1",
  projectId: "project_1",
  domain: "example.com",
  locationCode: 2840,
  languageCode: "en",
  locationName: null,
  devices: "mobile" as const,
  serpDepth: 40,
  scheduleInterval: "weekly" as const,
  isActive: true,
};

const archivedTarget = {
  ...sourceConfig,
  id: "config_archived",
  locationName: "Austin,Texas,United States",
  isActive: false,
};

const baseCreateInput = {
  projectId: "project_1",
  projectMarket: { locationCode: 2840, languageCode: "en" },
  domain: "example.com",
  locationCode: 2840,
  languageCode: "en",
  locationName: "Austin,Texas,United States",
  devices: "mobile" as const,
  serpDepth: 40,
  scheduleInterval: "weekly" as const,
  copyKeywordsFrom: { configId: "config_1", organizationId: "org_1" },
};

function stubLocationAccepted() {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          tasks: [{ status_code: 20000, status_message: "Ok." }],
        }),
        { status: 200 },
      ),
    ),
  );
}

describe("RankTrackingService.createConfigWithCopiedKeywords", () => {
  beforeEach(() => {
    stubLocationAccepted();
    mocks.getConfigByProjectDomainMarket.mockResolvedValue(null);
    mocks.getConfigsForProject.mockResolvedValue([]);
    mocks.getConfigById.mockImplementation(
      async ({ configId }: { configId: string }) =>
        configId === "config_1"
          ? sourceConfig
          : configId === "config_archived"
            ? { ...archivedTarget, isActive: true }
            : null,
    );
    mocks.getKeywordsForConfig.mockResolvedValue([]);
    mocks.createConfig.mockResolvedValue(undefined);
    mocks.createConfigWithKeywords.mockResolvedValue(undefined);
    mocks.updateConfig.mockResolvedValue(undefined);
    mocks.reactivateConfigWithKeywords.mockResolvedValue(undefined);
    mocks.isHostedServerAuthMode.mockResolvedValue(true);
    mocks.getPaidPlanId.mockResolvedValue("base-plan");
  });

  it("creates a new config and its copied keywords atomically without leaking source metrics", async () => {
    const inserted: Array<Record<string, unknown>> = [];
    mocks.createConfigWithKeywords.mockImplementation(
      async (_config: unknown, rows: Array<Record<string, unknown>>) => {
        inserted.push(...rows);
      },
    );
    mocks.getKeywordsForConfig.mockResolvedValue([
      {
        id: "kw_1",
        keyword: "BrandName",
        matchCase: true,
        pinnedAt: "2026-04-01T00:00:00.000Z",
        searchVolume: 12000,
        keywordDifficulty: 45,
        cpc: 3.5,
      },
    ]);

    const result =
      await RankTrackingService.createConfigWithCopiedKeywords(baseCreateInput);

    expect(result.copiedKeywords).toBe(1);
    expect(mocks.createConfig).not.toHaveBeenCalled();
    expect(mocks.createConfigWithKeywords).toHaveBeenCalledTimes(1);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      configId: result.config.id,
      keyword: "BrandName",
      matchCase: true,
      pinnedAt: "2026-04-01T00:00:00.000Z",
    });
    expect(inserted[0]).not.toHaveProperty("searchVolume");
    expect(inserted[0]).not.toHaveProperty("cpc");
    expect(inserted[0]).not.toHaveProperty("keywordDifficulty");
  });

  it("reactivates an archived config and inserts only non-duplicate copied keywords atomically", async () => {
    const inserted: Array<Record<string, unknown>> = [];
    mocks.reactivateConfigWithKeywords.mockImplementation(
      async (
        _id: string,
        _projectId: string,
        _updates: unknown,
        rows: Array<Record<string, unknown>>,
      ) => {
        inserted.push(...rows);
      },
    );
    mocks.getConfigByProjectDomainMarket.mockResolvedValue(archivedTarget);
    mocks.getKeywordsForConfig.mockImplementation(async (configId: string) =>
      configId === "config_1"
        ? [
            {
              id: "kw_1",
              keyword: "new term",
              matchCase: false,
              pinnedAt: null,
            },
            {
              id: "kw_2",
              keyword: "already tracked",
              matchCase: false,
              pinnedAt: null,
            },
          ]
        : [{ id: "existing_1", keyword: "already tracked", matchCase: false }],
    );

    const result =
      await RankTrackingService.createConfigWithCopiedKeywords(baseCreateInput);

    expect(result.config.id).toBe("config_archived");
    expect(result.copiedKeywords).toBe(1);
    expect(mocks.updateConfig).not.toHaveBeenCalled();
    expect(mocks.reactivateConfigWithKeywords).toHaveBeenCalledTimes(1);
    expect(inserted).toMatchObject([
      { configId: "config_archived", keyword: "new term" },
    ]);
  });

  it("caps copied keywords at the plan limit and reports what did not fit", async () => {
    mocks.getKeywordsForConfig.mockResolvedValue(
      Array.from({ length: 1050 }, (_, i) => ({
        id: `kw_${i}`,
        keyword: `term ${i}`,
        matchCase: false,
        pinnedAt: null,
      })),
    );

    const result =
      await RankTrackingService.createConfigWithCopiedKeywords(baseCreateInput);

    expect(result.copiedKeywords).toBe(1000);
    expect(result.overLimit).toEqual({ limit: 1000, notAdded: 50 });
  });

  it("rejects a missing or foreign copy source with NOT_FOUND before writing any config or keywords", async () => {
    await expect(
      RankTrackingService.createConfigWithCopiedKeywords({
        ...baseCreateInput,
        copyKeywordsFrom: { configId: "foreign", organizationId: "org_1" },
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mocks.createConfig).not.toHaveBeenCalled();
    expect(mocks.createConfigWithKeywords).not.toHaveBeenCalled();
    expect(mocks.updateConfig).not.toHaveBeenCalled();
    expect(mocks.reactivateConfigWithKeywords).not.toHaveBeenCalled();
  });
});
