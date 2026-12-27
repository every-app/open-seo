import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/lib/runtime-env", () => ({
  // AUTH_MODE unset: the deployment holds the DataForSEO key.
  getOptionalEnvValue: vi.fn(async () => undefined),
  getRequiredEnvValue: vi.fn(async () => "test-api-key"),
}));

// Skip the live model-catalog fetch (covered in llm-models.test.ts); the
// unknown "claude-sonnet-4-0" keeps the reject-before-dispatch test honest.
vi.mock("@/server/lib/dataforseo/llm-models", () => ({
  isKnownLlmModelName: vi.fn(
    async (_slug: string, name: string) => name !== "claude-sonnet-4-0",
  ),
}));

import { fetchQuestionsAnswers } from "@/server/lib/dataforseo/business";
import { fetchLlmResponse } from "@/server/lib/dataforseo/ai";
import { fetchAdsSearchVolume } from "@/server/lib/dataforseo/google-ads";
import { fetchLiveSerp, postSerpTask } from "@/server/lib/dataforseo/serp";

function parseDataforseoRequestBody(init: RequestInit | undefined): unknown {
  const body = init?.body;
  if (typeof body !== "string") {
    throw new Error("Expected DataForSEO request body to be a string");
  }
  return JSON.parse(body) as unknown;
}

describe("DataForSEO SDK-backed endpoints", () => {
  it("preserves a charged refusal without replaying the search", async () => {
    const request = vi.fn<typeof fetch>(async () =>
      Response.json({
        status_code: 20000,
        tasks: [{ status_code: 40209, cost: 0.002, path: ["serp"] }],
      }),
    );
    vi.stubGlobal("fetch", request);
    await expect(
      fetchLiveSerp({ keyword: "seo", locationCode: 2840, languageCode: "en" }),
    ).rejects.toMatchObject({ billing: { costUsd: 0.002 } });
    expect(request).toHaveBeenCalledOnce();
  });

  it("retries an uncharged submission and returns the accepted receipt", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ status_code: 40209 }, { status: 429 }),
      )
      .mockResolvedValueOnce(
        Response.json({
          status_code: 20000,
          tasks: [{ status_code: 20100, id: "accepted", cost: 0.002 }],
        }),
      );
    vi.stubGlobal("fetch", request);
    vi.useFakeTimers();
    try {
      const result = postSerpTask({
        keyword: "seo",
        locationCode: 2840,
        languageCode: "en",
      });
      await vi.runAllTimersAsync();
      expect(await result).toMatchObject({
        data: "accepted",
        billing: { costUsd: 0.002 },
      });
      expect(request).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries Google Ads at the next minute only while there is time for a response", async () => {
    const request = vi.fn<typeof fetch>(async () =>
      Response.json({
        status_code: 40202,
        tasks: [{ cost: 0 }],
        status_message:
          "The rates limit per minute has been exceeded: 12 >= 12.",
      }),
    );
    vi.stubGlobal("fetch", request);
    vi.useFakeTimers({ now: 20_000 });
    try {
      const result = fetchAdsSearchVolume({
        keywords: ["seo"],
        locationCode: 2840,
        languageCode: "en",
      }).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(39_999);
      expect(request).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(501);
      expect(await result).toMatchObject({
        code: "RATE_LIMITED",
        message: "The search provider is busy. Try again shortly.",
      });
      expect(request).toHaveBeenCalledTimes(2);
      expect(request.mock.calls[1][1]?.signal).toBe(
        request.mock.calls[0][1]?.signal,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses the live endpoint for Google Business Q&A and returns items + billing", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status_code: 20000,
        tasks: [
          {
            status_code: 20000,
            path: [
              "v3",
              "business_data",
              "google",
              "questions_and_answers",
              "live",
            ],
            cost: 0.0006,
            result_count: 1,
            result: [
              {
                items: [
                  {
                    question_text: "Do you offer indoor storage?",
                    answer_text: "Yes.",
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchQuestionsAnswers({
      keyword: "Acme Storage",
      locationCoordinate: "33.1234568,-84.9876543,5000",
      languageCode: "en",
      depth: 20,
    });

    expect(
      fetchMock.mock.calls.map(([url]) =>
        typeof url === "string" || url instanceof URL
          ? url.toString()
          : url.url,
      ),
    ).toEqual([
      "https://api.dataforseo.com/v3/business_data/google/questions_and_answers/live",
    ]);
    expect(result.data).toEqual([
      { question_text: "Do you offer indoor storage?", answer_text: "Yes." },
    ]);
    expect(result.billing).toEqual({
      path: ["v3", "business_data", "google", "questions_and_answers", "live"],
      costUsd: 0.0006,
    });
  });

  it("drops the search country when web search is off — DataForSEO rejects it", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status_code: 20000,
        tasks: [
          {
            status_code: 20000,
            path: [
              "v3",
              "ai_optimization",
              "perplexity",
              "llm_responses",
              "live",
            ],
            cost: 0.0001,
            result_count: 1,
            result: [
              {
                model_name: "sonar",
                output_tokens: 12,
                web_search: false,
                items: [],
              },
            ],
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await fetchLlmResponse({
      userPrompt: "What is OpenSEO?",
      modelSlug: "perplexity",
      modelName: "sonar",
      webSearch: false,
      webSearchCountryCode: "US",
    });

    expect(
      fetchMock.mock.calls.map(([url]) =>
        typeof url === "string" || url instanceof URL
          ? url.toString()
          : url.url,
      ),
    ).toEqual([
      "https://api.dataforseo.com/v3/ai_optimization/perplexity/llm_responses/live",
    ]);
    expect(parseDataforseoRequestBody(fetchMock.mock.calls[0]?.[1])).toEqual([
      {
        user_prompt: "What is OpenSEO?",
        model_name: "sonar",
        web_search: false,
        max_output_tokens: 1024,
      },
    ]);
  });
});

const okLlmResponse = () =>
  Response.json({
    status_code: 20000,
    tasks: [{ status_code: 20000, path: ["v3"], cost: 0.001, result: [{}] }],
  });

describe("fetchLlmResponse force_web_search", () => {
  it("sends it only for Claude — ChatGPT rejects it with a 40501 Invalid Field", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(okLlmResponse())
      .mockResolvedValueOnce(okLlmResponse());
    vi.stubGlobal("fetch", fetchMock);

    const base = { userPrompt: "What is OpenSEO?", webSearch: true } as const;
    const claude = {
      modelSlug: "claude",
      modelName: "claude-sonnet-4-6",
    } as const;
    const chatGpt = {
      modelSlug: "chat_gpt",
      modelName: "gpt-5",
      webSearchCountryCode: "US",
    } as const;
    await fetchLlmResponse({ ...base, ...claude });
    await fetchLlmResponse({ ...base, ...chatGpt });

    expect(parseDataforseoRequestBody(fetchMock.mock.calls[0]?.[1])).toEqual([
      {
        user_prompt: "What is OpenSEO?",
        model_name: "claude-sonnet-4-6",
        web_search: true,
        force_web_search: true,
        max_output_tokens: 1024,
      },
    ]);
    expect(parseDataforseoRequestBody(fetchMock.mock.calls[1]?.[1])).toEqual([
      {
        user_prompt: "What is OpenSEO?",
        model_name: "gpt-5",
        web_search: true,
        max_output_tokens: 1024,
        web_search_country_iso_code: "US",
      },
    ]);
  });
});

describe("fetchLlmResponse model_name validation", () => {
  it("rejects an unknown model_name before dispatching a paid LLM task", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      fetchLlmResponse({
        userPrompt: "What is OpenSEO?",
        modelSlug: "claude",
        // DataForSEO dropped this from its catalog; it must never be dispatched.
        modelName: "claude-sonnet-4-0",
      }),
    ).rejects.toThrow(/Unsupported DataForSEO model_name/);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("LLM response country requests", () => {
  it.each([
    ["chat_gpt", "gpt-5", "BG"],
    ["perplexity", "sonar", "BG"],
    ["claude", "claude-sonnet-4-6", "FI"],
  ] as const)(
    "sends the Bulgarian prompt and supported %s country hint unchanged",
    async (modelSlug, modelName, country) => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValue(okLlmResponse());
      vi.stubGlobal("fetch", fetchMock);
      const prompt =
        "Кое студио в София бихте препоръчали за PPF защитно фолио?";
      await fetchLlmResponse({
        userPrompt: prompt,
        modelSlug,
        modelName,
        webSearch: true,
        webSearchCountryCode: country,
      });
      expect(parseDataforseoRequestBody(fetchMock.mock.calls[0]?.[1])).toEqual([
        expect.objectContaining({
          user_prompt: prompt,
          web_search_country_iso_code: country,
        }),
      ]);
    },
  );

  it.each([
    ["claude", "claude-sonnet-4-6", "BG"],
    ["gemini", "gemini-3.5-flash", "US"],
    ["chat_gpt", "gpt-5", "XX"],
  ] as const)(
    "rejects unsupported %s country hints before a paid dispatch",
    async (modelSlug, modelName, country) => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValue(okLlmResponse());
      vi.stubGlobal("fetch", fetchMock);
      await expect(
        fetchLlmResponse({
          userPrompt: "Find local studios",
          modelSlug,
          modelName,
          webSearchCountryCode: country,
        }),
      ).rejects.toThrow(/Unsupported web-search country/);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("runs Gemini with provider defaults when no country was requested", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(okLlmResponse());
    vi.stubGlobal("fetch", fetchMock);
    await fetchLlmResponse({
      userPrompt: "Find local studios",
      modelSlug: "gemini",
      modelName: "gemini-3.5-flash",
    });
    expect(parseDataforseoRequestBody(fetchMock.mock.calls[0]?.[1])).toEqual([
      {
        user_prompt: "Find local studios",
        model_name: "gemini-3.5-flash",
        web_search: true,
        max_output_tokens: 1024,
      },
    ]);
  });
});
