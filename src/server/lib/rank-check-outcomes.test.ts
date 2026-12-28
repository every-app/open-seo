import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchCloroRankCheckTaskResult } from "./cloro/serp";
import { fetchRankCheckTaskResult } from "./dataforseo/serp";

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("./provider-access", () => ({
  getCloroFetch: async () => fetch,
  getDataforseoFetch: async () => fetch,
}));

const query = {
  taskId: "task-a",
  keywordId: "kw-1",
  keyword: "alpha",
  targetDomain: "example.com",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each([
  {
    provider: "cloro",
    collect: fetchCloroRankCheckTaskResult,
    empty: {
      task: { id: query.taskId, status: "COMPLETED" },
      credits: { creditsCharged: 0 },
      response: { organicResults: [] },
    },
    failed: {
      task: {
        id: query.taskId,
        taskType: "GOOGLE",
        status: "FAILED",
        latencyMs: 241380,
      },
      response: {
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "Task failed after max retries",
        },
      },
    },
    details: {
      path: "/v1/async/task",
      taskType: "GOOGLE",
      status: "INTERNAL_SERVER_ERROR",
      retriesExhausted: true,
      latencyMs: 241380,
    },
  },
  {
    provider: "dataforseo",
    collect: fetchRankCheckTaskResult,
    empty: {
      status_code: 20000,
      tasks: [{ status_code: 40102, status_message: "No Search Results." }],
    },
    failed: {
      status_code: 20000,
      tasks: [
        { status_code: 40101, status_message: "Internal SE Server Error." },
      ],
    },
    details: { path: "/v3/serp/google/organic/task_get", status: 40101 },
  },
])(
  "$provider queued rank checks",
  ({ provider, collect, empty, failed, details }) => {
    it("counts an empty search as checked without a ranking", async () => {
      const warn = vi.spyOn(console, "warn");
      vi.stubGlobal("fetch", async () => Response.json(empty));
      await expect(collect(query)).resolves.toMatchObject({
        status: "completed",
        result: { position: null },
      });
      expect(warn).not.toHaveBeenCalled();
    });

    it("reports an upstream failure without recording a miss", async () => {
      const warn = vi.spyOn(console, "warn");
      vi.stubGlobal("fetch", async () => Response.json(failed));
      await expect(collect(query)).resolves.toMatchObject({
        status: "failed",
        upstreamFailure: true,
      });
      const event = `${provider}.upstream-task-failed`;
      expect(warn).toHaveBeenCalledExactlyOnceWith(event, {
        event,
        ...details,
      });
    });
  },
);

it("keeps unrecognized Cloro errors private and separate from confirmed outages", async () => {
  const warn = vi.spyOn(console, "warn");
  vi.stubGlobal("fetch", async () =>
    Response.json({
      task: { id: query.taskId, status: "FAILED" },
      response: { error: { code: "PRIVATE", message: "private keyword" } },
    }),
  );
  await fetchCloroRankCheckTaskResult(query);
  expect(warn).toHaveBeenCalledExactlyOnceWith("cloro.task-failed", {
    event: "cloro.task-failed",
    path: "/v1/async/task",
    status: "FAILED",
  });
});
