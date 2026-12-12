import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { workerEnv } = vi.hoisted(() => ({
  workerEnv: {} as Record<string, unknown>,
}));
vi.mock("cloudflare:workers", () => ({ env: workerEnv }));

import { dataforseoPost } from "@/server/lib/dataforseo/core";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  workerEnv.FIRECRAWL_API_KEY = "fc-key";
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  for (const key of Object.keys(workerEnv)) delete workerEnv[key];
  vi.unstubAllGlobals();
});

function alexandriaAnswer(result: object) {
  return Response.json({ success: true, data: { alexandria: [result] } });
}

const SERP_ENVELOPE = {
  status_code: 20000,
  tasks: [
    {
      status_code: 20000,
      path: ["v3", "serp", "google", "organic", "live", "advanced"],
      result: [{ items: [] }],
    },
  ],
};

describe("DataForSEO through Firecrawl", () => {
  it("sends a served call to Alexandria and answers with DataForSEO's envelope", async () => {
    fetchMock.mockResolvedValue(alexandriaAnswer({ data: SERP_ENVELOPE }));

    const response = await dataforseoPost(
      "/v3/dataforseo_labs/google/keyword_suggestions/live",
      [
        {
          keyword: "hrt",
          include_clickstream_data: false,
          filters: ["keyword_info.search_volume", ">", 10],
        },
      ],
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.firecrawl.dev/v2/scrape");
    expect(new Headers(init?.headers).get("Authorization")).toBe(
      "Bearer fc-key",
    );
    expect(init?.body).toBe(
      JSON.stringify({
        alexandria: {
          provider: "dataforseo",
          capability: "keywords/suggestions",
          options: {
            keyword: "hrt",
            filters: '["keyword_info.search_volume",">",10]',
          },
        },
      }),
    );
    // The cost DataForSEO's billing envelope requires is filled in.
    expect(response?.tasks?.[0]).toMatchObject({ cost: 0, status_code: 20000 });
  });

  it("sends calls Firecrawl doesn't serve to the treg fallback", async () => {
    workerEnv.TREG_API_TOKEN = "treg-key";
    fetchMock
      .mockResolvedValueOnce(
        // Alexandria refuses an option it doesn't take; nothing was billed.
        alexandriaAnswer({
          error: { code: "invalid_option", message: "no", status: 400 },
        }),
      )
      .mockImplementation(async () =>
        Response.json({ status_code: 20000, tasks: [] }),
      );

    await dataforseoPost("/v3/backlinks/summary/live", [
      { target: "a.com", tag: "x" },
    ]);
    await dataforseoPost("/v3/serp/google/organic/task_post", [
      { keyword: "hrt" },
    ]);

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://api.firecrawl.dev/v2/scrape",
      "https://treg.to/call/dataforseo/backlinks/summary/live",
      "https://treg.to/call/dataforseo/serp/google/organic/task_post",
    ]);
  });

  it("names the keys that would serve a call Firecrawl can't", async () => {
    await expect(
      dataforseoPost("/v3/serp/google/organic/task_post", [{ keyword: "hrt" }]),
    ).rejects.toThrow("Set DATAFORSEO_API_KEY or TREG_API_TOKEN");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is never used in hosted mode, which meters DataForSEO's cost", async () => {
    workerEnv.AUTH_MODE = "hosted";
    workerEnv.DATAFORSEO_API_KEY = "dfs-key";
    fetchMock.mockResolvedValue(Response.json(SERP_ENVELOPE));

    await dataforseoPost("/v3/serp/google/organic/live/advanced", [
      { keyword: "hrt" },
    ]);

    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.dataforseo.com/v3/serp/google/organic/live/advanced",
    );
  });
});
