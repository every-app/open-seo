import { beforeEach, describe, expect, it, vi } from "vitest";
import { DataforseoChargedTaskError } from "@/server/lib/dataforseo/envelope";
import { serpSnapshotItemSchema } from "@/server/lib/dataforseo/serp";
import { AppError } from "@/server/lib/errors";
import { CLORO_USD_PER_CREDIT } from "./pricing";
import {
  fetchCloroLiveSerp,
  fetchCloroRankCheckTaskResult,
  postCloroRankCheckTasks,
} from "@/server/lib/cloro/serp";

vi.mock("cloudflare:workers", () => ({ env: {} }));

const mocks = vi.hoisted(() => ({
  getOptionalEnvValue: vi.fn<(name: string) => Promise<string | undefined>>(),
}));

vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: mocks.getOptionalEnvValue,
}));

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.toString() : input.url;
}

function parseRequestBody(init: RequestInit | undefined): unknown {
  if (typeof init?.body !== "string") {
    throw new Error("Expected JSON string request body");
  }
  return JSON.parse(init.body) as unknown;
}

beforeEach(() => {
  mocks.getOptionalEnvValue.mockImplementation(async (name) =>
    name === "CLORO_API_KEY" ? "cloro-test-key" : undefined,
  );
});

describe("cloro live SERP", () => {
  it("maps organic results, features, PAA, redirect domains, and reads X-Credits-Charged", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          result: {
            aioverview: { text: "Summary answer" },
            ads: [
              {
                blockPosition: "top",
                title: "Sponsored Tool",
                url: "https://ads.example.com/landing",
                domain: "www.ads.example.com",
                description: "Try free",
              },
              {
                blockPosition: "bottom",
                title: "Bottom Ad",
                url: "https://bottom.example.com",
              },
            ],
            knowledgeGraph: {
              title: "SEO",
              description: "Search engine optimization",
              website: "https://en.wikipedia.org/wiki/SEO",
            },
            localResults: [{ title: "Local SEO Agency" }],
            topStories: [
              { title: "Google Update", link: "https://news.example.com/a" },
            ],
            organicResults: [
              {
                position: 1,
                title: "Result One",
                link: "https://www.example.com/guide",
                displayedLink: "www.example.com › guide",
                snippet: "Guide snippet",
              },
              {
                position: 2,
                title: "Redirect Result",
                link: "",
                redirectLink: "https://www.google.com/goto?url=CAES123",
                displayedLink: "docs.target.io › start",
                snippet: "Docs snippet",
              },
            ],
            peopleAlsoAsk: [
              {
                question: "What is SEO?",
                type: "LINK",
                snippet: "Optimizing sites for search.",
                link: "https://www.moz.com/learn/seo",
              },
              { question: "How long does SEO take?", type: "UNKNOWN" },
            ],
            videos: {
              items: [
                { title: "SEO 101", link: "https://www.youtube.com/watch?v=1" },
              ],
            },
            inlineImages: { images: [{ title: "Chart" }] },
            shoppingCards: [{ title: "SEO Book" }],
          },
        }),
        {
          status: 200,
          headers: {
            "content-type": "application/json",
            "x-credits-charged": "7",
          },
        },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await fetchCloroLiveSerp({
      keyword: "seo guide",
      locationCode: 2826,
      languageCode: "en",
      locationName: "London,England,United Kingdom",
      device: "mobile",
      depth: 20,
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(requestUrl(url)).toBe("https://api.cloro.dev/v1/monitor/google");
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer cloro-test-key",
    );
    expect(parseRequestBody(init)).toEqual({
      query: "seo guide",
      country: "GB",
      hl: "en",
      location: "London,England,United Kingdom",
      device: "mobile",
      pages: 2,
    });
    expect(response.billing).toEqual({
      path: ["cloro", "v1", "monitor", "google"],
      costUsd: 7 * CLORO_USD_PER_CREDIT,
    });

    const organic = response.data.filter((item) => item.type === "organic");
    expect(organic).toMatchObject([
      {
        rank_group: 1,
        domain: "example.com",
        url: "https://www.example.com/guide",
      },
      {
        rank_group: 2,
        domain: "docs.target.io",
        url: "https://www.google.com/goto?url=CAES123",
      },
    ]);
    expect(serpSnapshotItemSchema.parse(organic[1]).domain).toBe(
      "docs.target.io",
    );
    const titles = response.data.map((item) => item.title);
    expect(titles.indexOf("Sponsored Tool")).toBeLessThan(
      titles.indexOf("Result One"),
    );
    expect(titles.indexOf("Bottom Ad")).toBeGreaterThan(
      titles.indexOf("Redirect Result"),
    );
    expect(new Set(response.data.map((item) => item.type))).toEqual(
      new Set([
        "ai_overview",
        "paid",
        "knowledge_panel",
        "local_pack",
        "top_stories",
        "organic",
        "people_also_ask",
        "video",
        "images",
        "shopping",
      ]),
    );
    expect(
      response.data.find((item) => item.type === "people_also_ask"),
    ).toMatchObject({
      items: [
        {
          title: "What is SEO?",
          expanded_element: [
            {
              url: "https://www.moz.com/learn/seo",
              domain: "moz.com",
              description: "Optimizing sites for search.",
            },
          ],
        },
        { title: "How long does SEO take?", expanded_element: [] },
      ],
    });
  });

  it("records billing on invalid sync responses only when Cloro reports a positive charge", async () => {
    const query = { keyword: "seo", locationCode: 2840, languageCode: "en" };
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ success: true, result: "unexpected" }), {
          status: 200,
          headers: { "x-credits-charged": "5" },
        }),
      ),
    );
    await expect(fetchCloroLiveSerp(query)).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof DataforseoChargedTaskError &&
        error.billing.costUsd === 5 * CLORO_USD_PER_CREDIT,
    );

    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          new Response(JSON.stringify({ success: false }), { status: 200 }),
        ),
    );
    await expect(fetchCloroLiveSerp(query)).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AppError &&
        !(error instanceof DataforseoChargedTaskError),
    );

    // An empty result object without a charge header is malformed, not billable.
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ success: true, result: {} }), {
          status: 200,
        }),
      ),
    );
    await expect(fetchCloroLiveSerp(query)).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AppError &&
        !(error instanceof DataforseoChargedTaskError),
    );

    // An explicit empty organicResults array is a valid 0-result Google SERP.
    vi.stubGlobal("fetch", async () =>
      Response.json({ success: true, result: { organicResults: [] } }),
    );
    await expect(fetchCloroLiveSerp(query)).resolves.toMatchObject({
      data: [],
      billing: { costUsd: 0 },
    });
  });
});

describe("cloro async rank check tasks", () => {
  const rankQuery = {
    taskId: "cloro-task-1",
    keywordId: "kw-1",
    keyword: "alpha",
    targetDomain: "example.com",
  };

  it("does not bill a completed rank check from a quote alone", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        task: { id: rankQuery.taskId, status: "COMPLETED" },
        credits: { creditsToCharge: 5, creditsCharged: null },
        response: { organicResults: [] },
      }),
    );
    await expect(
      fetchCloroRankCheckTaskResult(rankQuery),
    ).resolves.toMatchObject({
      status: "completed",
      costUsd: 0,
      legacyQuoteUsd: 5 * CLORO_USD_PER_CREDIT,
    });
  });

  it("posts a batch without charging the quote and collects the final cost", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          success: true,
          summary: { total: 2, succeeded: 1, failed: 1 },
          results: [
            {
              success: true,
              index: 0,
              task: { id: "cloro-task-1", status: "QUEUED" },
              credits: { creditsToCharge: 5, creditsCharged: null },
            },
            {
              success: true,
              index: 0,
              task: { id: "cloro-task-dup", status: "QUEUED" },
              credits: { creditsToCharge: 5, creditsCharged: null },
            },
            {
              success: false,
              index: 1,
              error: { code: "VALIDATION_ERROR", message: "bad query" },
            },
            { success: false, index: 2, error: { code: "UPSTREAM_ERROR" } },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          task: { id: "cloro-task-1", status: "PROCESSING" },
          credits: { creditsToCharge: 5, creditsCharged: null },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          task: { id: "cloro-task-1", status: "COMPLETED" },
          credits: { creditsToCharge: 5, creditsCharged: 5 },
          response: {
            organicResults: [
              { position: 1, title: "Other", link: "https://other.com" },
              {
                position: 2,
                title: "Blog",
                link: "https://blog.example.com/post",
              },
            ],
            peopleAlsoAsk: [{ question: "Q1" }],
          },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const onUpstreamFailure = vi.fn();
    const posted = await postCloroRankCheckTasks({
      onUpstreamFailure,
      tasks: [
        { keyword: "alpha", keywordId: "kw-1", device: "desktop" },
        { keyword: "beta", keywordId: "kw-2", device: "mobile" },
        { keyword: "gamma", keywordId: "kw-3", device: "mobile" },
      ],
      locationCode: 2840,
      languageCode: "en",
      depth: 100,
    });

    expect(parseRequestBody(fetchMock.mock.calls[0][1])).toMatchObject(
      [54, 57, 57].map((udm) => ({ payload: { pages: 10, udm } })),
    );
    expect(onUpstreamFailure.mock.calls).toEqual([
      [{ keyword: "gamma", keywordId: "kw-3", device: "mobile" }],
    ]);
    expect(posted.data).toEqual([
      {
        keyword: "alpha",
        keywordId: "kw-1",
        device: "desktop",
        taskId: "cloro-task-1",
        provider: "cloro",
        confirmedChargesOnly: true,
      },
    ]);
    expect(posted.billing).toEqual({
      path: ["cloro", "v1", "async", "task", "batch"],
      costUsd: 0,
    });

    await expect(fetchCloroRankCheckTaskResult(rankQuery)).resolves.toEqual({
      status: "pending",
    });
    await expect(fetchCloroRankCheckTaskResult(rankQuery)).resolves.toEqual({
      status: "completed",
      costUsd: 5 * CLORO_USD_PER_CREDIT,
      result: {
        keywordId: "kw-1",
        keyword: "alpha",
        position: 2,
        url: "https://blog.example.com/post",
        serpFeatures: ["organic", "people_also_ask"],
      },
    });
  });

  it("reports FAILED async tasks with zero billed cost and unparseable COMPLETED tasks with their billed cost", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          Response.json({
            task: { id: "cloro-task-2", status: "FAILED" },
            credits: { creditsToCharge: 3, creditsCharged: 0 },
            response: {
              error: { code: "UPSTREAM_ERROR", message: "Google returned 503" },
            },
          }),
        )
        .mockResolvedValueOnce(
          Response.json({
            task: { id: "cloro-task-3", status: "COMPLETED" },
            credits: { creditsToCharge: 3, creditsCharged: 3 },
            response: "corrupt",
          }),
        ),
    );

    await expect(fetchCloroRankCheckTaskResult(rankQuery)).resolves.toEqual({
      status: "failed",
      message: "Google returned 503",
      upstreamFailure: true,
      providerCode: "UPSTREAM_ERROR",
      costUsd: 0,
    });
    await expect(
      fetchCloroRankCheckTaskResult(rankQuery),
    ).resolves.toMatchObject({
      status: "failed",
      costUsd: 3 * CLORO_USD_PER_CREDIT,
    });
  });
});
