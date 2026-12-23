import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { aiObservations, aiRuns } from "@/db/schema";
import { AiVisibilityRepository as repo } from "../repositories/AiVisibilityRepository";
import { estimateCost } from "./aiVisibilityCost";
import { runCheck, startRun } from "./aiVisibilityRuns";
import { setSchedule } from "./aiVisibilitySchedule";
import { saveTracker } from "./aiVisibilitySetup";
import { getTracker } from "./aiVisibilityState";
import { configuration, customer } from "./aiVisibilityTestFixtures";
import { sendCreditsExhaustedEvent } from "@/server/email/onboarding-drip";

const { testDb, workflow, hosted, credits, getNumberValue } = await vi.hoisted(
  async () => {
    const { createAiVisibilityTestDb } = await import("../aiVisibilityTestDb");
    return {
      testDb: await createAiVisibilityTestDb(),
      workflow: { create: vi.fn(), get: vi.fn() },
      hosted: vi.fn(),
      getNumberValue: vi.fn(),
      credits: vi.fn(),
    };
  },
);
vi.mock("cloudflare:workers", () => ({
  env: {
    DATABASE_PROVIDER: "d1",
    AI_VISIBILITY_WORKFLOW: workflow,
    FLAGS: { getNumberValue },
  },
}));
vi.mock("@/db", () => ({ db: testDb.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: testDb.runBatch }));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async () => "dataforseo-key",
  isHostedServerAuthMode: hosted,
}));
vi.mock("@/server/billing/subscription", () => ({
  getOrCreateOrganizationCustomer: async () => ({ id: "organization" }),
  getUsageCreditsRemaining: credits,
}));
vi.mock("@/server/email/onboarding-drip", () => ({
  sendCreditsExhaustedEvent: vi.fn(),
}));

const projectId = "project";
const workflowStatus = (status: string) =>
  workflow.get.mockResolvedValue({ status: async () => ({ status }) });
const scheduledCloroPercent = (value: number) =>
  getNumberValue.mockImplementation(async (key: string) =>
    key === "cloro-ai-scheduled-traffic-percent" ? value : 0,
  );

beforeEach(async () => {
  await testDb.seedProject();
  await repo.saveConfiguration(
    configuration({
      engines: ["chatgpt"],
      prompts: [{ text: "Which SEO tools?" }, { text: "Is OpenSEO good?" }],
    }),
  );
  workflowStatus("running");
  hosted.mockResolvedValue(false);
  getNumberValue.mockResolvedValue(0);
  credits.mockResolvedValue({ monthlyRemaining: 0, topupRemaining: 0 });
});

describe("AI visibility checks of excluded prompts", () => {
  it("collects excluded prompts and preserves the setting used at the start of the run", async () => {
    const { id, text } = (await getTracker({ projectId })).prompts[0];
    await saveTracker({
      projectId,
      prompts: [{ id, text, excludeFromMetrics: true }],
    });
    const run = await runCheck({ projectId, maxCostUsd: 1 }, customer);
    expect(run.expected).toBe(2);
    await saveTracker({
      projectId,
      prompts: [{ id, text, excludeFromMetrics: false }],
    });
    const collected = await repo.getObservations([run.id]);
    expect(collected.find((o) => o.promptId === id)).toMatchObject({
      excludeFromMetrics: true,
    });
  });

  it("keeps the last measured run when checking an excluded prompt on its own", async () => {
    const input = { projectId, maxCostUsd: 1 };
    const first = await runCheck(input, customer);
    await repo.updateRun(first.id, {
      status: "completed",
      createdAt: "2026-09-01T12:00:00.000Z",
    });
    const { id, text } = (await getTracker({ projectId })).prompts[0];
    await saveTracker({
      projectId,
      prompts: [{ id, text, excludeFromMetrics: true }],
    });
    const latest = await runCheck({ ...input, promptIds: [id] }, customer);
    const state = await getTracker({ projectId });
    expect(state.recentRuns[0].id).toBe(latest.id);
    expect(state.previousMetricsRunId).toBe(first.id);
  });
});

describe("AI visibility checks", () => {
  it("runs one check at a time and points a second start at the running one", async () => {
    const run = await runCheck({ projectId, maxCostUsd: 1 }, customer);
    expect(run).toMatchObject({ status: "queued", expected: 2, pending: 2 });
    expect(workflow.create).toHaveBeenCalledWith({
      id: run.id,
      params: { runId: run.id, customer: { ...customer, projectId } },
    });
    await expect(
      runCheck({ projectId, maxCostUsd: 1 }, customer),
    ).rejects.toMatchObject({ reason: "RUN_IN_PROGRESS", runId: run.id });
    expect(workflow.create).toHaveBeenCalledOnce();
  });

  it("pins live checks to Cloro at its approved price independently of scheduled and SERP traffic", async () => {
    hosted.mockResolvedValue(true);
    credits.mockResolvedValue({ monthlyRemaining: 6, topupRemaining: 0 });
    getNumberValue.mockImplementation(async (key: string) =>
      key === "cloro-ai-live-traffic-percent" ? 100 : 0,
    );
    const run = await runCheck({ projectId, maxCostUsd: 0.006 }, customer);
    expect(workflow.create.mock.calls[0][0]).toMatchObject({
      params: { runId: run.id, provider: "cloro" },
    });
    expect(getNumberValue).toHaveBeenCalledExactlyOnceWith(
      "cloro-ai-live-traffic-percent",
      0,
    );
  });

  it("quotes the same provider it starts during a partial rollout", async () => {
    hosted.mockResolvedValue(true);
    credits.mockResolvedValue({ monthlyRemaining: 6, topupRemaining: 0 });
    // This project's first live draw is 68%.
    getNumberValue.mockResolvedValue(75);
    const quote = await estimateCost({ projectId });
    expect(quote).toMatchObject({
      runNowCostCredits: 6,
      providerCostUsd: 0.0031,
    });
    await runCheck({ projectId, maxCostUsd: quote.runNowCostUsd }, customer);
    expect(workflow.create.mock.calls[0][0]).toMatchObject({
      params: { provider: "cloro" },
    });
  });

  it("respects the quoted maximum if Cloro is turned off before approval", async () => {
    hosted.mockResolvedValue(true);
    getNumberValue.mockResolvedValue(75);
    const quote = await estimateCost({ projectId });
    getNumberValue.mockResolvedValue(0);
    await expect(
      runCheck({ projectId, maxCostUsd: quote.runNowCostUsd }, customer),
    ).rejects.toMatchObject({ reason: "COST_LIMIT_EXCEEDED" });
    expect(workflow.create).not.toHaveBeenCalled();
  });

  it("prices the first live check separately and refuses a higher price before enabling", async () => {
    hosted.mockResolvedValue(true);
    credits.mockResolvedValue({ monthlyRemaining: 20, topupRemaining: 0 });
    await setSchedule({ projectId, enabled: false }, customer);
    getNumberValue.mockImplementation(async (key: string) =>
      key === "cloro-ai-live-traffic-percent" ? 100 : 0,
    );
    const quote = await estimateCost({ projectId });
    expect(quote).toMatchObject({ costUsd: 0.004, baselineCostUsd: 0.006 });
    const enable = {
      projectId,
      enabled: true,
      maxBaselineCostUsd: quote.baselineCostUsd ?? 0,
    };
    getNumberValue.mockResolvedValueOnce(0);
    await expect(setSchedule(enable, customer)).rejects.toMatchObject({
      reason: "COST_LIMIT_EXCEEDED",
    });
    expect((await getTracker({ projectId })).tracker?.enabled).toBe(false);
    expect(workflow.create).not.toHaveBeenCalled();

    const { run } = await setSchedule(enable, customer);
    expect(run?.trigger).toBe("baseline");
    expect(workflow.create.mock.calls[0][0]).toMatchObject({
      params: { provider: "cloro" },
    });
    expect((await estimateCost({ projectId })).baselineCostUsd).toBeNull();
  });

  it.each(["manual", "baseline"] as const)(
    "starts a large %s check at its scheduled quote and provider during a partial rollout",
    async (trigger) => {
      hosted.mockResolvedValue(true);
      credits.mockResolvedValue({ monthlyRemaining: 1000, topupRemaining: 0 });
      // This project's first draw is 68%: Cloro at 75%, DataForSEO at 50%.
      scheduledCloroPercent(50);
      await saveTracker({
        projectId,
        prompts: Array.from({ length: 99 }, (_, i) => ({
          text: `Prompt ${i}`,
        })),
      });
      // 101 answers in two batches at $0.0012 each and 28% markup. Live, they
      // would cost $0.004 each.
      const dataforseo = await estimateCost({ projectId });
      expect(dataforseo).toMatchObject({
        runNowCostUsd: 0.156,
        baselineCostUsd: 0.156,
      });
      scheduledCloroPercent(75);
      const { runNowCostUsd } = await estimateCost({ projectId });
      expect(runNowCostUsd).toBeGreaterThan(dataforseo.runNowCostUsd);

      const start = (max: number) =>
        trigger === "manual"
          ? runCheck({ projectId, maxCostUsd: max }, customer)
          : setSchedule(
              { projectId, enabled: true, maxBaselineCostUsd: max },
              customer,
            ).then(({ run }) => run);
      await expect(start(dataforseo.runNowCostUsd)).rejects.toMatchObject({
        reason: "COST_LIMIT_EXCEEDED",
      });
      expect(await start(runNowCostUsd)).toMatchObject({
        trigger,
        pollAfterSeconds: 20,
      });
      expect(workflow.create.mock.calls[0][0]).toMatchObject({
        params: { provider: "cloro", balances: [1000, 0] },
      });
    },
  );

  it("requires a live quote when editing an enabled schedule before its first check", async () => {
    const update = {
      projectId,
      enabled: true,
      scheduleInterval: "daily",
    } as const;
    await expect(setSchedule(update, customer)).rejects.toMatchObject({
      reason: "COST_LIMIT_EXCEEDED",
    });
    expect((await getTracker({ projectId })).tracker).toMatchObject({
      enabled: true,
      scheduleInterval: "weekly",
    });
    expect(workflow.create).not.toHaveBeenCalled();

    const { baselineCostUsd } = await estimateCost({
      projectId,
      scheduleInterval: "daily",
    });
    const { run } = await setSchedule(
      { ...update, maxBaselineCostUsd: baselineCostUsd ?? 0 },
      customer,
    );
    expect(run?.trigger).toBe("baseline");
    const later = await setSchedule(
      { ...update, scheduleInterval: "monthly" },
      customer,
    );
    expect(later.run).toBeNull();
    expect(later.state.tracker?.scheduleInterval).toBe("monthly");
  });

  it.each([
    // Only the 0% rollout rules out Cloro's higher scheduled rate.
    [0, 19, 0.0144, 72],
    [1, 24, 0.0186, 72],
    [75, 24, 0.0186, 36],
    [100, 24, 0.0186, 36],
  ])(
    "quotes the scheduled ceiling and selected live price at %i%%",
    async (percent, scheduled, raw, live) => {
      hosted.mockResolvedValue(true);
      getNumberValue.mockResolvedValue(percent);
      const quote = await estimateCost({
        projectId,
        scheduleInterval: "weekly",
        patch: {
          prompts: Array.from({ length: 10 }, (_, i) => ({
            text: `Which SEO tool for team ${i}?`,
          })),
        },
      });
      expect(quote).toMatchObject({
        promptCount: 12,
        costCredits: scheduled,
        providerCostUsd: raw,
        monthlyCostUsd: (scheduled * 4) / 1000,
        runNowCostCredits: live,
      });
    },
  );

  it("selects Cloro for a scheduled run using the scheduled flag", async () => {
    getNumberValue.mockImplementation(async (key: string) =>
      key === "cloro-ai-scheduled-traffic-percent" ? 100 : 0,
    );
    const config = await repo.getConfiguration(projectId);
    if (!config) throw new Error("Expected saved configuration");
    await startRun(config, "scheduled", customer);
    expect(workflow.create.mock.calls[0][0]).toMatchObject({
      params: { provider: "cloro" },
    });
  });

  it("collects Google AI Mode once a saved tracker turns it on", async () => {
    await saveTracker({ projectId, engines: ["chatgpt", "google_ai_mode"] });

    const run = await runCheck({ projectId, maxCostUsd: 1 }, customer);

    const answers = await repo.getObservations([run.id]);
    expect(new Set(answers.map((answer) => answer.engine))).toEqual(
      new Set(["chatgpt", "google_ai_mode"]),
    );
  });

  it("fails a check whose workflow stopped, so it never blocks the next one", async () => {
    const stuck = await runCheck({ projectId, maxCostUsd: 1 }, customer);
    await testDb.db
      .update(aiRuns)
      .set({ status: "running", createdAt: "2026-01-01T00:00:00.000Z" });
    workflowStatus("errored");

    const next = await runCheck({ projectId, maxCostUsd: 1 }, customer);

    expect(next.id).not.toBe(stuck.id);
    expect(await repo.getRunInternal(stuck.id)).toMatchObject({
      status: "failed",
    });
    expect(
      await testDb.db
        .selectDistinct({ status: aiObservations.status })
        .from(aiObservations)
        .where(eq(aiObservations.runId, stuck.id)),
    ).toEqual([{ status: "failed" }]);
  });

  it("keeps a running check when its workflow lookup fails", async () => {
    const run = await runCheck({ projectId, maxCostUsd: 1 }, customer);
    await testDb.db.update(aiRuns).set({
      status: "running",
      createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    });
    workflow.get.mockRejectedValue(new Error("internal error"));

    await expect(
      runCheck({ projectId, maxCostUsd: 1 }, customer),
    ).rejects.toMatchObject({ reason: "RUN_IN_PROGRESS", runId: run.id });
    expect(await repo.getRunInternal(run.id)).toMatchObject({
      status: "running",
    });
  });

  it("terminates a check whose workflow is still running after 12 hours, so it stops blocking", async () => {
    const stuck = await runCheck({ projectId, maxCostUsd: 1 }, customer);
    await testDb.db
      .update(aiRuns)
      .set({ status: "running", createdAt: "2026-01-01T00:00:00.000Z" });
    const terminate = vi.fn();
    workflow.get.mockResolvedValue({
      status: async () => ({ status: "running" }),
      terminate,
    });

    const next = await runCheck({ projectId, maxCostUsd: 1 }, customer);

    expect(next.id).not.toBe(stuck.id);
    expect(terminate).toHaveBeenCalled();
    expect(await repo.getRunInternal(stuck.id)).toMatchObject({
      status: "failed",
    });
  });

  it("marks only prompts with collected answer text as having results", async () => {
    const run = await runCheck({ projectId, maxCostUsd: 1 }, customer);
    const answers = await repo.getObservations([run.id]);
    for (const answer of answers)
      await testDb.db
        .update(aiObservations)
        .set({
          status: "completed",
          // A completed collection without text means no answer was shown.
          answerMarkdown:
            answer.prompt === "Is OpenSEO good?" ? "OpenSEO is good." : null,
        })
        .where(eq(aiObservations.id, answer.id));

    const { prompts } = await getTracker({ projectId });

    expect(
      Object.fromEntries(
        prompts.map((prompt) => [prompt.text, prompt.hasResults]),
      ),
    ).toEqual({ "Is OpenSEO good?": true, "Which SEO tools?": false });
  });

  it("refuses a check that now costs more than the approved maximum", async () => {
    await expect(
      runCheck({ projectId, maxCostUsd: 0.001 }, customer),
    ).rejects.toMatchObject({ reason: "COST_LIMIT_EXCEEDED" });
    expect(await repo.listRuns(projectId)).toEqual([]);
  });

  it("refuses a check the credits cannot cover before it starts, and says why on the tracker", async () => {
    hosted.mockResolvedValue(true);

    await expect(
      runCheck({ projectId, maxCostUsd: 1 }, customer),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_CREDITS" });

    expect(await repo.listRuns(projectId)).toEqual([]);
    expect(workflow.create).not.toHaveBeenCalled();
    expect((await repo.getTracker(projectId))?.lastSkipReason).toBe(
      "INSUFFICIENT_CREDITS",
    );
    expect(sendCreditsExhaustedEvent).toHaveBeenCalledWith(customer);
  });

  it("drops the credits notice once a later check starts", async () => {
    hosted.mockResolvedValue(true);
    await expect(
      runCheck({ projectId, maxCostUsd: 1 }, customer),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_CREDITS" });
    credits.mockResolvedValue({ monthlyRemaining: 1000, topupRemaining: 0 });

    await runCheck({ projectId, maxCostUsd: 1 }, customer);

    expect((await repo.getTracker(projectId))?.lastSkipReason).toBeNull();
  });

  it("starts a check that top-up credits cover after research overdrew monthly credits", async () => {
    hosted.mockResolvedValue(true);
    credits.mockResolvedValue({
      monthlyRemaining: -1000,
      topupRemaining: 1000,
    });

    const run = await runCheck({ projectId, maxCostUsd: 1 }, customer);

    expect(run.status).toBe("queued");
  });
});
