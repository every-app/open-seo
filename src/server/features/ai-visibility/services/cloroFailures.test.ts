import { expect, it, vi } from "vitest";
import {
  collectAiLiveBatch,
  collectAiRound,
  postAiBatch,
} from "./aiVisibilityCollection";
import { customer } from "./aiVisibilityTestFixtures";
const cloroFetch = vi.hoisted(() => vi.fn<typeof fetch>());
vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("cloudflare:workflows", () => ({
  NonRetryableError: class extends Error {},
}));
vi.mock("@/server/lib/provider-access", () => ({
  getCloroFetch: async () => cloroFetch,
}));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: async () => false,
}));
vi.mock("../repositories/AiVisibilityRepository", () => ({
  AiVisibilityRepository: {
    getRunInternal: async () => ({ projectId: "project" }),
    getProject: async () => ({ domain: "example.com", name: "Example" }),
    listCompetitors: async () => [],
    listPendingObservationIds: async () => ["answer-0", "answer-1"],
    failPendingObservations: async () => {},
  },
}));
const runId = "run";
const market = {
  locationCode: 2840,
  languageCode: "en",
  provider: "cloro",
} as const;
const pendingTask = {
  engine: "chatgpt",
  tag: "answer-0",
  prompt: "Which SEO tools?",
  attempts: 1,
  taskId: "private-receipt",
  provider: "cloro",
  costUsd: 0,
} as const;
const tasks = [pendingTask, { ...pendingTask, tag: "answer-1" }];
it("keeps an unreadable poll pending without reporting a terminal failure", async () => {
  const warn = vi.spyOn(console, "warn");
  cloroFetch.mockResolvedValueOnce(Response.json({}));
  const round = await collectAiRound(runId, [pendingTask], true);
  expect(round.pending).toEqual([pendingTask]);
  expect(warn).toHaveBeenCalledWith(
    "cloro.ai-visibility.poll-failed",
    expect.objectContaining({
      runId,
      kind: "invalid_response",
      observationId: "answer-0",
    }),
  );
  expect(warn).not.toHaveBeenCalledWith(
    "cloro.ai-visibility.answer-failed",
    expect.anything(),
  );
});

it("identifies rejected entries at submission", async () => {
  const warn = vi.spyOn(console, "warn");
  cloroFetch.mockResolvedValueOnce(
    Response.json({
      success: true,
      results: [
        { index: 0, success: false, error: { code: "UPSTREAM_ERROR" } },
      ],
    }),
  );
  await postAiBatch(runId, customer, market, {
    engine: "chatgpt",
    tasks: [pendingTask],
  });
  expect(warn).toHaveBeenCalledWith(
    "cloro.ai-visibility.answer-failed",
    expect.objectContaining({
      runId,
      stage: "post",
      kind: "rejected",
      observationId: "answer-0",
      providerCode: "UPSTREAM_ERROR",
    }),
  );
});
it("distinguishes failed Cloro tasks from unreadable answers without logging receipts or response text", async () => {
  const warn = vi.spyOn(console, "warn");
  cloroFetch
    .mockResolvedValueOnce(
      Response.json({
        task: { id: "private-receipt", status: "FAILED" },
        response: {
          error: { code: "UPSTREAM_ERROR", message: "private-message" },
        },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        task: { id: "private-receipt", status: "COMPLETED" },
        response: {},
      }),
    );
  await collectAiRound(runId, tasks, true);
  const event = "cloro.ai-visibility.answer-failed";
  expect(warn).toHaveBeenCalledWith(
    event,
    expect.objectContaining({
      runId,
      engine: "chatgpt",
      stage: "read",
      observationId: "answer-0",
      kind: "task_failed",
      providerCode: "UPSTREAM_ERROR",
      code: "UPSTREAM_UNAVAILABLE",
    }),
  );
  expect(warn).toHaveBeenCalledWith(
    event,
    expect.objectContaining({
      observationId: "answer-1",
      kind: "invalid_response",
      code: "INTERNAL_ERROR",
    }),
  );
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(
    /private-|Which SEO tools/,
  );
});

it("correlates a live Cloro HTTP failure without logging unknown provider codes", async () => {
  const warn = vi.spyOn(console, "warn");
  cloroFetch.mockResolvedValueOnce(
    Response.json(
      { error: { code: "PRIVATE", message: "sensitive" } },
      { status: 524 },
    ),
  );
  await collectAiLiveBatch(runId, customer, market, [pendingTask]);
  expect(warn).toHaveBeenCalledWith(
    "cloro.ai-visibility.answer-failed",
    expect.objectContaining({
      runId,
      stage: "live",
      kind: "http",
      httpStatus: 524,
      engine: "chatgpt",
      observationId: "answer-0",
    }),
  );
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(/PRIVATE|sensitive/);
});
