import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSerpResultsTool } from "./get-serp-results";
import { makeToolContext, textContent } from "./tool-test-support";
import { serpSchema } from "@/shared/mcp-contracts";
import { AppError } from "@/server/lib/errors";
import type * as r2CacheModule from "@/server/lib/r2-cache";

const mocks = vi.hoisted(() => ({
  createDataforseoClient: vi.fn(),
  fetchSerpTaskResult: vi.fn(),
  fetchCloroLiveSerpsBatch: vi.fn(),
  chooseSerpProvider: vi.fn<() => Promise<"dataforseo" | "cloro">>(),
  getAccessibleProject: vi.fn(),
  cache: new Map<string, unknown>(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/r2-cache", async (importOriginal) => ({
  ...(await importOriginal<typeof r2CacheModule>()),
  getCached: async (key: string) => mocks.cache.get(key) ?? null,
  getCachedStrict: async (key: string) => mocks.cache.get(key) ?? null,
  setCached: async (key: string, value: unknown) => {
    mocks.cache.set(key, value);
  },
}));
vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: mocks.createDataforseoClient,
  fetchSerpTaskResult: mocks.fetchSerpTaskResult,
  SERP_ANALYSIS_DEPTH: 10,
}));
vi.mock("@/server/lib/cloro/metered", () => ({
  fetchCloroLiveSerpsBatch: mocks.fetchCloroLiveSerpsBatch,
}));
vi.mock("@/server/lib/serp-provider", () => ({
  chooseSerpProvider: mocks.chooseSerpProvider,
}));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: {
    getAccessibleProject: mocks.getAccessibleProject,
  },
}));

const toolContext = makeToolContext();
const args = { projectId: "project_1", queries: [{ keyword: "seo tools" }] };

function organic(position: number, domain: string) {
  return { type: "organic", rank_group: position, domain };
}

/** Each query posts search "t1", which polls answer with `search.outcome`. */
function mockSearch(outcome: unknown) {
  const search = { outcome };
  const post = vi.fn<(input: unknown) => Promise<string>>(async () => "t1");
  mocks.createDataforseoClient.mockReturnValue({
    serp: {
      taskPostBatch: (inputs: unknown[], onBilled: (costUsd: number) => void) =>
        Promise.allSettled(
          inputs.map(async (input) => {
            const taskId = await post(input);
            onBilled(0.00216);
            return taskId;
          }),
        ),
    },
  });
  mocks.fetchSerpTaskResult.mockImplementation(async () => search.outcome);
  return { post, search };
}

const completed = (...items: unknown[]) => ({ status: "completed", items });
const pending = { status: "pending" };

/** Runs fake time forward until a call that's polling has answered. */
async function untilAnswered<T>(call: Promise<T>) {
  const state = { answered: false };
  void call.finally(() => {
    state.answered = true;
  });
  while (!state.answered) await vi.advanceTimersByTimeAsync(3000);
  return call;
}

function itemsOf(result: { structuredContent?: unknown }) {
  const [first] = serpSchema.parse(result.structuredContent).results;
  if (!first.ok) throw new Error(first.error);
  return first.items;
}

describe("get_serp_results", () => {
  beforeEach(() => {
    mocks.cache.clear();
    mocks.chooseSerpProvider.mockResolvedValue("dataforseo");
    mocks.getAccessibleProject.mockResolvedValue({
      id: "project_1",
      locationCode: 2840,
      languageCode: "en",
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the page in order, with each organic row's position", async () => {
    mockSearch(
      completed(
        { type: "featured_snippet", domain: "s.com" },
        organic(1, "a.com"),
        organic(2, "b.com"),
      ),
    );

    const result = await getSerpResultsTool.handler(args, toolContext);

    expect(
      itemsOf(result).map(({ type, position, domain }) => [
        type,
        position,
        domain,
      ]),
    ).toEqual([
      ["featured_snippet", null, "s.com"],
      ["organic", 1, "a.com"],
      ["organic", 2, "b.com"],
    ]);
  });

  it("returns each People Also Ask question, with its answer when Google shows one", async () => {
    mockSearch(
      completed({
        type: "people_also_ask",
        items: [
          {
            title: "Czy ekogroszek będzie droższy?",
            expanded_element: [
              {
                type: "people_also_ask_expanded_element",
                url: "https://a.pl/ceny",
                domain: "a.pl",
                description: "Ceny rosną.",
              },
            ],
          },
          {
            title: "Jaka jest cena tony węgla?",
            expanded_element: [
              {
                type: "people_also_ask_ai_overview_expanded_element",
                items: null,
              },
            ],
          },
        ],
      }),
    );

    const result = await getSerpResultsTool.handler(args, toolContext);

    expect(itemsOf(result)).toEqual([
      {
        type: "people_also_ask",
        position: null,
        title: "Czy ekogroszek będzie droższy?",
        url: "https://a.pl/ceny",
        domain: "a.pl",
        description: "Ceny rosną.",
      },
      {
        type: "people_also_ask",
        position: null,
        title: "Jaka jest cena tony węgla?",
        url: null,
        domain: null,
        description: null,
      },
    ]);
    expect(textContent(result)).toContain("Jaka jest cena tony węgla?");
  });

  it("searches to the requested depth", async () => {
    const { post } = mockSearch(completed(organic(1, "a.com")));

    await getSerpResultsTool.handler({ ...args, depth: 30 }, toolContext);

    expect(post).toHaveBeenCalledWith(expect.objectContaining({ depth: 30 }));
  });

  it("answers a repeat of a finished search from the cache instead of paying or polling again", async () => {
    const { post } = mockSearch(completed(organic(1, "a.com")));

    const first = await getSerpResultsTool.handler(args, toolContext);
    const repeat = await getSerpResultsTool.handler(args, toolContext);

    expect(post).toHaveBeenCalledTimes(1);
    expect(mocks.fetchSerpTaskResult).toHaveBeenCalledTimes(1);
    expect(first.structuredContent.meta?.creditsCharged).toBe(3);
    expect(repeat.structuredContent.meta?.creditsCharged).toBe(0);
    expect(repeat.structuredContent.results).toEqual(
      first.structuredContent.results,
    );
  });

  it("checks a still-running search once on a repeat instead of polling it", async () => {
    vi.useFakeTimers();
    mockSearch(pending);
    await untilAnswered(getSerpResultsTool.handler(args, toolContext));
    const polls = mocks.fetchSerpTaskResult.mock.calls.length;

    // No fake time passes: a repeat that waited to poll again would hang.
    const repeat = await getSerpResultsTool.handler(args, toolContext);

    expect(textContent(repeat)).toContain("still running");
    expect(mocks.fetchSerpTaskResult).toHaveBeenCalledTimes(polls + 1);
  });

  it("keeps the paid search after a failed poll without logging its task or response", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { post } = mockSearch(completed(organic(1, "a.com")));
    const request = { ...args, finalUrls: true };
    await getSerpResultsTool.handler(request, toolContext);
    mocks.fetchSerpTaskResult.mockRejectedValueOnce(
      new AppError("DATAFORSEO_AUTH_FAILED", "provider diagnostic", {
        responseBody: "private query",
      }),
    );

    const waiting = await getSerpResultsTool.handler(request, toolContext);
    expect(textContent(waiting)).toContain("2-3 minutes");
    expect(log.mock.calls).toEqual([
      ["serp-reads.poll failed", "DATAFORSEO_AUTH_FAILED"],
    ]);
    const result = await getSerpResultsTool.handler(request, toolContext);
    expect(itemsOf(result)).toHaveLength(1);
    expect(post).toHaveBeenCalledOnce();
  });

  it("posts a mobile SERP separately from a desktop one", async () => {
    const { post } = mockSearch(completed(organic(1, "a.com")));

    await getSerpResultsTool.handler(args, toolContext);
    await getSerpResultsTool.handler(
      { ...args, queries: [{ keyword: "seo tools", device: "mobile" }] },
      toolContext,
    );

    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenLastCalledWith(
      expect.objectContaining({ device: "mobile" }),
    );
  });

  it("starts a finalUrls search of its own without waiting on it, and a repeat collects it once it's in", async () => {
    const { post, search } = mockSearch(completed(organic(1, "a.com")));
    // A finished default search must not answer for it: its URLs are wrapped.
    await getSerpResultsTool.handler(args, toolContext);
    const polls = mocks.fetchSerpTaskResult.mock.calls.length;
    const finalUrls = { ...args, finalUrls: true };

    const first = await getSerpResultsTool.handler(finalUrls, toolContext);
    expect(post).toHaveBeenLastCalledWith(
      expect.objectContaining({ finalUrls: true }),
    );
    expect(textContent(first)).toContain("2-3 minutes");
    expect(mocks.fetchSerpTaskResult).toHaveBeenCalledTimes(polls);

    search.outcome = pending;
    const early = await getSerpResultsTool.handler(finalUrls, toolContext);
    expect(textContent(early)).toContain("2-3 minutes");

    search.outcome = completed(organic(1, "a.com"));
    const repeat = await getSerpResultsTool.handler(finalUrls, toolContext);
    expect(post).toHaveBeenCalledTimes(2);
    expect(itemsOf(repeat)).toHaveLength(1);
  });

  it("says to call again when the search isn't back, without charging for the repeat", async () => {
    vi.useFakeTimers();
    const { post, search } = mockSearch(pending);

    const first = await untilAnswered(
      getSerpResultsTool.handler(args, toolContext),
    );
    expect(textContent(first)).toContain("at no extra charge");

    search.outcome = completed(organic(1, "a.com"));
    const repeat = await untilAnswered(
      getSerpResultsTool.handler(args, toolContext),
    );

    expect(post).toHaveBeenCalledTimes(1);
    expect(repeat.structuredContent.meta?.creditsCharged).toBe(0);
    expect(itemsOf(repeat)).toHaveLength(1);
  });

  it("buys a fresh search after one failed or came back empty", async () => {
    const { post, search } = mockSearch({
      status: "failed",
      message: "Internal Error.",
    });

    const failed = await getSerpResultsTool.handler(args, toolContext);
    expect(textContent(failed)).toContain("Internal Error.");

    search.outcome = completed();
    const empty = await getSerpResultsTool.handler(args, toolContext);
    expect(textContent(empty)).toContain("(0 results)");

    search.outcome = completed(organic(1, "a.com"));
    await getSerpResultsTool.handler(args, toolContext);

    expect(post).toHaveBeenCalledTimes(3);
  });

  it("fetches Cloro live SERPs synchronously, caches results for free repeats, and keeps finalUrls on DataForSEO", async () => {
    mocks.chooseSerpProvider.mockResolvedValue("cloro");
    mocks.fetchCloroLiveSerpsBatch.mockImplementationOnce(
      async (_customer, _queries, onBilled: (costUsd: number) => void) => {
        onBilled(0.00155);
        return [{ status: "fulfilled", value: [organic(1, "cloro-hit.com")] }];
      },
    );

    const first = await getSerpResultsTool.handler(args, toolContext);
    expect(first.structuredContent.meta?.creditsCharged).toBe(2);
    expect(itemsOf(first)).toMatchObject([
      { type: "organic", position: 1, domain: "cloro-hit.com" },
    ]);
    expect(mocks.fetchCloroLiveSerpsBatch).toHaveBeenCalledTimes(1);

    // Repeat is answered from the R2 cache with no second provider call.
    const repeat = await getSerpResultsTool.handler(args, toolContext);
    expect(repeat.structuredContent.meta?.creditsCharged).toBe(0);
    expect(mocks.fetchCloroLiveSerpsBatch).toHaveBeenCalledTimes(1);
    expect(itemsOf(repeat)).toMatchObject([
      { type: "organic", position: 1, domain: "cloro-hit.com" },
    ]);

    // finalUrls stays on DataForSEO even when Cloro is selected.
    const { post } = mockSearch(completed(organic(1, "a.com")));
    await getSerpResultsTool.handler({ ...args, finalUrls: true }, toolContext);
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({ finalUrls: true }),
    );
  });

  it("returns deep keyword results from Cloro when selected", async () => {
    mocks.chooseSerpProvider.mockResolvedValue("cloro");
    mocks.fetchCloroLiveSerpsBatch.mockResolvedValueOnce([
      { status: "fulfilled", value: [organic(80, "deep.com")] },
    ]);
    const result = await getSerpResultsTool.handler(
      { ...args, depth: 100 },
      toolContext,
    );
    expect(itemsOf(result)).toMatchObject([
      { position: 80, domain: "deep.com" },
    ]);
  });

  it("collects a pending DataForSEO receipt even if traffic flips to Cloro", async () => {
    vi.useFakeTimers();
    const { search } = mockSearch(pending);
    await untilAnswered(getSerpResultsTool.handler(args, toolContext));

    mocks.chooseSerpProvider.mockResolvedValue("cloro");
    search.outcome = completed(organic(1, "dfs-hit.com"));

    const collected = await getSerpResultsTool.handler(args, toolContext);
    expect(mocks.fetchCloroLiveSerpsBatch).not.toHaveBeenCalled();
    expect(itemsOf(collected)).toMatchObject([
      { type: "organic", position: 1, domain: "dfs-hit.com" },
    ]);
  });
});
