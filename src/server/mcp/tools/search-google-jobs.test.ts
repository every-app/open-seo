import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { searchGoogleJobsTool } from "./search-google-jobs";
import { makeToolContext, textContent } from "./tool-test-support";
import { AppError } from "@/server/lib/errors";
import type * as r2CacheModule from "@/server/lib/r2-cache";

const mocks = vi.hoisted(() => ({
  googleJobsTaskPost: vi.fn(),
  fetchGoogleJobsTaskResult: vi.fn(),
  getAccessibleProject: vi.fn(),
  cache: new Map<string, unknown>(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/r2-cache", async (importOriginal) => ({
  ...(await importOriginal<typeof r2CacheModule>()),
  getCachedStrict: async (key: string) => mocks.cache.get(key) ?? null,
  setCached: async (key: string, value: unknown) => {
    mocks.cache.set(key, value);
  },
}));
vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: () => ({
    serp: { googleJobsTaskPost: mocks.googleJobsTaskPost },
  }),
  fetchGoogleJobsTaskResult: mocks.fetchGoogleJobsTaskResult,
}));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: { getAccessibleProject: mocks.getAccessibleProject },
}));

const toolContext = makeToolContext();
const args = { projectId: "project_1", keyword: "registered nurse" };

const job = {
  type: "google_jobs_item",
  rank_group: 1,
  title: "Registered Nurse - Critical Care",
  employer_name: "VA Portland Health Care System",
  source_name: "via USAJobs",
  source_url: "https://www.usajobs.gov/job/895225600",
  salary: "96,237 a year",
};

describe("search_google_jobs", () => {
  beforeEach(() => {
    mocks.cache.clear();
    mocks.getAccessibleProject.mockResolvedValue({
      id: "project_1",
      locationCode: 2840,
      languageCode: "en",
    });
    mocks.googleJobsTaskPost.mockResolvedValue("task-1");
    mocks.fetchGoogleJobsTaskResult.mockResolvedValue({
      status: "completed",
      items: [job],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("buys one search in the project's market and returns its listings", async () => {
    const result = await searchGoogleJobsTool.handler(args, toolContext);

    expect(mocks.googleJobsTaskPost).toHaveBeenCalledWith({
      keyword: "registered nurse",
      locationCode: 2840,
      languageCode: "en",
      depth: 10,
    });
    expect(result.structuredContent).toMatchObject({
      status: "completed",
      jobs: [
        {
          position: 1,
          title: "Registered Nurse - Critical Care",
          employer: "VA Portland Health Care System",
          source: "via USAJobs",
          url: "https://www.usajobs.gov/job/895225600",
          salary: "96,237 a year",
        },
      ],
    });
    expect(textContent(result)).toContain("VA Portland Health Care System");
  });

  it("says to call again when the search isn't back, and the repeat collects it without buying it again", async () => {
    vi.useFakeTimers();
    mocks.fetchGoogleJobsTaskResult.mockResolvedValue({ status: "pending" });
    const first = searchGoogleJobsTool.handler(args, toolContext);
    const state = { answered: false };
    void first.finally(() => {
      state.answered = true;
    });
    while (!state.answered) await vi.advanceTimersByTimeAsync(3000);
    expect(textContent(await first)).toContain("at no extra charge");

    mocks.fetchGoogleJobsTaskResult.mockResolvedValue({
      status: "completed",
      items: [job],
    });
    const repeat = await searchGoogleJobsTool.handler(args, toolContext);

    expect(mocks.googleJobsTaskPost).toHaveBeenCalledTimes(1);
    expect(repeat.structuredContent).toMatchObject({
      status: "completed",
      jobs: [{ title: "Registered Nurse - Critical Care" }],
    });
  });

  it("explains when DataForSEO does not support Google Jobs in a country", async () => {
    mocks.googleJobsTaskPost.mockRejectedValueOnce(
      new AppError("VALIDATION_ERROR", "Invalid Field: 'location_code'."),
    );

    await expect(
      searchGoogleJobsTool.handler(
        { ...args, locationCode: 2036 },
        toolContext,
      ),
    ).rejects.toThrow(/Google Jobs is not available for Australia/);
  });
});
