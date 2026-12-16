import { expect, it, vi } from "vitest";

vi.mock("@/server/lib/runtime-env", () => ({
  // AUTH_MODE unset: the deployment holds the DataForSEO key.
  getOptionalEnvValue: vi.fn(async () => undefined),
  getRequiredEnvValue: vi.fn(async () => "test-api-key"),
}));

import {
  postGoogleJobsTask,
  postLocalRankCheckTasks,
  postSerpTask,
} from "@/server/lib/dataforseo/serp";

const query = { keyword: "seo tools", locationCode: 2840, languageCode: "en" };

/** Stubs task_post to answer with `tasks` and returns the posted tasks. */
function stubTaskPost(tasks: object[]) {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ status_code: 20000, tasks }));
  vi.stubGlobal("fetch", fetchMock);
  return (): unknown => {
    const body = fetchMock.mock.calls[0][1]?.body;
    if (typeof body !== "string") throw new Error("Expected a string body");
    return JSON.parse(body);
  };
}

it("posts one high-priority search that repairs a poisoned page, and bills it", async () => {
  const posted = stubTaskPost([
    { id: "task-1", status_code: 20100, cost: 0.0024 },
  ]);

  const { data, billing } = await postSerpTask(query);

  expect(data).toBe("task-1");
  expect(billing.costUsd).toBe(0.0024);
  expect(posted()).toEqual([
    expect.objectContaining({
      depth: 10,
      priority: 2,
      resolve_poisoned_results: true,
    }),
  ]);
});

it("posts a finalUrls search on the standard queue, whose results aren't goto-wrapped", async () => {
  const posted = stubTaskPost([{ id: "task-1", status_code: 20100 }]);

  await postSerpTask({ ...query, finalUrls: true });

  expect(JSON.stringify(posted())).not.toContain("priority");
});

it("posts a high-priority Google Jobs search with its radius in kilometres, and bills it", async () => {
  const posted = stubTaskPost([
    { id: "task-1", status_code: 20100, cost: 0.0024 },
  ]);

  const { data, billing } = await postGoogleJobsTask({
    ...query,
    locationName: "Portland,Oregon,United States",
    radiusKm: 40,
    depth: 20,
  });

  expect(data).toBe("task-1");
  expect(billing).toEqual({
    path: ["v3", "serp", "google", "jobs", "task_post"],
    costUsd: 0.0024,
  });
  expect(posted()).toEqual([
    {
      keyword: "seo tools",
      location_name: "Portland,Oregon,United States",
      language_code: "en",
      depth: 20,
      location_radius: "40",
      priority: 2,
    },
  ]);
});

it("rejects duplicate local rank-check tags before calling DataForSEO", async () => {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);

  await expect(
    postLocalRankCheckTasks({
      tasks: [
        { tag: "same", keyword: "a", locationCoordinate: "45.5,-122.6,14z" },
        { tag: "same", keyword: "b", locationCoordinate: "45.5,-122.6,14z" },
      ],
      languageCode: "en",
      device: "mobile",
      depth: 20,
    }),
  ).rejects.toThrow("tags must be unique");
  expect(fetchMock).not.toHaveBeenCalled();
});
