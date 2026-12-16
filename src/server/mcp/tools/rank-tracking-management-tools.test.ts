import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import { addRankTrackingKeywordsTool } from "./add-rank-tracking-keywords";
import { archiveRankTrackerTool } from "./archive-rank-tracker";
import { createRankTrackerTool } from "./create-rank-tracker";
import { getRankTrackerTool } from "./get-rank-tracker";
import { runRankTrackerTool } from "./run-rank-tracker";
import { setRankTrackerScheduleTool } from "./set-rank-tracker-schedule";
import { makeToolContext, textContent } from "./tool-test-support";

const mocks = vi.hoisted(() => ({
  getAccessibleProject: vi.fn(),
  createConfig: vi.fn(),
  getTracker: vi.fn(),
  addKeywords: vi.fn(),
  refreshKeywordMetrics: vi.fn(),
  triggerCheck: vi.fn(),
  estimateCost: vi.fn(),
  updateConfig: vi.fn(),
  getValidatedConfig: vi.fn(),
  updateConfigRow: vi.fn(),
  captureServerEvent: vi.fn(),
  waitUntil: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({
  env: {},
  waitUntil: mocks.waitUntil,
}));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: {
    getAccessibleProject: mocks.getAccessibleProject,
  },
}));
vi.mock("@/server/features/rank-tracking/services/RankTrackingService", () => ({
  RankTrackingService: {
    createConfig: mocks.createConfig,
    getTracker: mocks.getTracker,
    addKeywords: mocks.addKeywords,
    refreshKeywordMetrics: mocks.refreshKeywordMetrics,
    triggerCheck: mocks.triggerCheck,
    estimateCost: mocks.estimateCost,
    updateConfig: mocks.updateConfig,
  },
}));
vi.mock(
  "@/server/features/rank-tracking/repositories/RankTrackingRepository",
  () => ({ RankTrackingRepository: { updateConfig: mocks.updateConfigRow } }),
);
vi.mock(
  "@/server/features/rank-tracking/services/RankTrackingKeywordService",
  () => ({ getValidatedConfig: mocks.getValidatedConfig }),
);
vi.mock("@/server/lib/posthog", () => ({
  captureServerEvent: mocks.captureServerEvent,
}));

const projectId = "11111111-1111-4111-8111-111111111111";
const trackerId = "22222222-2222-4222-8222-222222222222";
const keywordId = "33333333-3333-4333-8333-333333333333";

const toolContext = makeToolContext();

const createdConfig = {
  id: trackerId,
  domain: "openseo.so",
  devices: "mobile",
  scheduleInterval: "manual",
};

describe("rank tracking management MCP tools", () => {
  beforeEach(() => {
    mocks.getAccessibleProject.mockResolvedValue({
      id: projectId,
      domain: "openseo.so",
      locationCode: 2840,
      languageCode: "en",
    });
    mocks.captureServerEvent.mockResolvedValue(undefined);
    mocks.refreshKeywordMetrics.mockResolvedValue({ updated: 1 });
  });

  it("creates a manual tracker from project defaults without spending credits", async () => {
    mocks.createConfig.mockResolvedValue(createdConfig);

    const parsed = z.object(createRankTrackerTool.config.inputSchema).parse({
      projectId,
    });
    const result = await createRankTrackerTool.handler(parsed, toolContext);

    expect(mocks.createConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: "openseo.so",
        devices: "mobile",
        serpDepth: 30,
        scheduleInterval: "manual",
      }),
    );
    expect(textContent(result)).toContain("no check was started");
    expect(result.structuredContent).toMatchObject({
      trackerId,
      config: createdConfig,
    });
    expect(mocks.captureServerEvent).toHaveBeenCalledWith({
      distinctId: "user_123",
      event: "rank_tracking:config_create",
      organizationId: "org_123",
      properties: {
        project_id: projectId,
        devices: "mobile",
        schedule: "manual",
        source: "mcp",
      },
    });
  });

  it("returns the live Google SERP link in both the text and the structured rows", async () => {
    mocks.getTracker.mockResolvedValue({
      config: {
        ...createdConfig,
        serpDepth: 40,
        locationCode: 2276,
        languageCode: "de",
        locationName: null,
      },
      results: { rows: [{ keyword: "seo tool" }], run: null },
    });

    const result = await getRankTrackerTool.handler(
      { projectId, trackerId },
      toolContext,
    );

    const url = "https://www.google.com/search?q=seo+tool&hl=de&gl=de&pws=0";
    expect(textContent(result)).toContain(url);
    expect(result.structuredContent).toMatchObject({
      results: { rows: [{ googleSerpUrl: url }] },
    });
  });

  it("requires maxCostCredits to run a rank tracker", () => {
    expect(
      z.object(runRankTrackerTool.config.inputSchema).safeParse({
        projectId,
        trackerId,
      }).success,
    ).toBe(false);
  });

  it("adds keywords under the credit-ceiling approval and reports the confirmed count", async () => {
    mocks.addKeywords.mockResolvedValue({ added: 1, addedIds: [keywordId] });

    const added = await addRankTrackingKeywordsTool.handler(
      {
        projectId,
        trackerId,
        keywords: ["seo", "SEO", "existing"],
        matchCase: true,
      },
      toolContext,
    );
    expect(textContent(added)).toContain("Added 1 of 3 requested");
    expect(textContent(added)).toContain(
      "Fetched search volume, difficulty and CPC for 1 keyword.",
    );
    expect(added.structuredContent).toMatchObject({ requested: 3, added: 1 });
    expect(mocks.addKeywords).toHaveBeenCalledWith(
      { configId: trackerId, projectId, organizationId: "org_123" },
      ["seo", "SEO", "existing"],
      {
        kind: "credit_ceiling",
        maxEstimatedScheduledCheckCredits: undefined,
      },
      true,
    );
  });

  it("keeps the add successful when a billing refusal stops the metrics fetch", async () => {
    mocks.addKeywords.mockResolvedValue({ added: 1, addedIds: [keywordId] });
    mocks.refreshKeywordMetrics.mockRejectedValue(
      new AppError("INSUFFICIENT_CREDITS"),
    );

    const added = await addRankTrackingKeywordsTool.handler(
      { projectId, trackerId, keywords: ["seo"] },
      toolContext,
    );

    expect(added.structuredContent).toMatchObject({ added: 1 });
    expect(textContent(added)).toContain(
      "Search volume was not fetched (INSUFFICIENT_CREDITS).",
    );
  });

  it("returns the created run ID and emits the telemetry contract, but not for an already-running tracker", async () => {
    mocks.triggerCheck.mockResolvedValue({ ok: true, runId: "run_1" });
    const started = await runRankTrackerTool.handler(
      { projectId, trackerId, maxCostCredits: 13 },
      toolContext,
    );

    expect(started.structuredContent).toMatchObject({
      started: true,
      runId: "run_1",
    });
    expect(mocks.triggerCheck).toHaveBeenCalledWith(
      expect.objectContaining({ maxCostCredits: 13 }),
    );
    expect(mocks.captureServerEvent).toHaveBeenCalledWith({
      distinctId: "user_123",
      event: "rank_tracking:check_trigger",
      organizationId: "org_123",
      properties: {
        project_id: projectId,
        config_id: trackerId,
        run_id: "run_1",
        source: "mcp",
      },
    });
    expect(mocks.waitUntil).toHaveBeenCalledTimes(1);

    mocks.triggerCheck.mockResolvedValue({
      ok: false,
      reason: "already_running",
      blockingRunId: "run_0",
    });
    const blocked = await runRankTrackerTool.handler(
      { projectId, trackerId, maxCostCredits: 13 },
      toolContext,
    );

    expect(textContent(blocked)).toContain("no additional check was charged");
    expect(blocked.structuredContent).toMatchObject({
      started: false,
      blockingRunId: "run_0",
    });
    expect(mocks.captureServerEvent).toHaveBeenCalledTimes(1);
  });

  it("changes the schedule only under an approved per-check ceiling", async () => {
    mocks.estimateCost.mockResolvedValue({
      costCredits: 10,
      scheduledEstimate: {
        costUsd: 0.012,
        costCredits: 12,
        checksPerMonth: 4,
        monthlyCostCredits: 48,
      },
      keywordCount: 3,
    });
    mocks.getValidatedConfig.mockResolvedValue({
      scheduleInterval: "weekly",
      nextCheckAt: "2026-12-12T04:00:00.000Z",
    });

    await expect(
      setRankTrackerScheduleTool.handler(
        { projectId, trackerId, scheduleInterval: "weekly" },
        toolContext,
      ),
    ).rejects.toThrow("costs up to 12 credits");
    expect(mocks.updateConfig).not.toHaveBeenCalled();

    const result = await setRankTrackerScheduleTool.handler(
      {
        projectId,
        trackerId,
        scheduleInterval: "weekly",
        maxEstimatedScheduledCheckCredits: 12,
      },
      toolContext,
    );
    expect(mocks.updateConfig).toHaveBeenCalledWith(trackerId, projectId, {
      scheduleInterval: "weekly",
      scheduleTime: undefined,
    });
    expect(textContent(result)).toContain(
      "Each check costs at most 12 credits including retries",
    );
    expect(result.structuredContent).toMatchObject({
      scheduleInterval: "weekly",
      scheduledEstimate: { costCredits: 12, checksPerMonth: 4 },
    });
  });

  it("restores the old schedule when keywords added mid-change push the cost past approval", async () => {
    mocks.getValidatedConfig.mockResolvedValue({
      scheduleInterval: "manual",
      nextCheckAt: null,
    });
    mocks.estimateCost
      .mockResolvedValueOnce({
        scheduledEstimate: { costUsd: 0.012, costCredits: 12 },
        keywordCount: 3,
      })
      .mockResolvedValueOnce({
        scheduledEstimate: { costUsd: 0.4, costCredits: 400 },
        keywordCount: 100,
      });

    await expect(
      setRankTrackerScheduleTool.handler(
        {
          projectId,
          trackerId,
          scheduleInterval: "daily",
          maxEstimatedScheduledCheckCredits: 12,
        },
        toolContext,
      ),
    ).rejects.toThrow("costs up to 400 credits");
    expect(mocks.updateConfigRow).toHaveBeenCalledWith(trackerId, projectId, {
      scheduleInterval: "manual",
      nextCheckAt: null,
    });
  });

  it("archives a tracker the way the web app does", async () => {
    await archiveRankTrackerTool.handler({ projectId, trackerId }, toolContext);

    expect(mocks.updateConfig).toHaveBeenCalledWith(trackerId, projectId, {
      isActive: false,
    });
  });
});
