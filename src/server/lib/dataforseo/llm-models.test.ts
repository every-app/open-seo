import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/lib/runtime-env", () => ({
  // AUTH_MODE unset: the deployment holds the DataForSEO key.
  getOptionalEnvValue: vi.fn(async () => undefined),
  getRequiredEnvValue: vi.fn(async () => "test-api-key"),
}));

import {
  isKnownLlmModelName,
  resolveLatestLlmModelName,
  type LlmResponseModelSlug,
} from "@/server/lib/dataforseo/llm-models";

type CatalogRow =
  | string
  | { model_name: string; web_search_supported: boolean };

function stubCatalog(rows: CatalogRow[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status_code: 20000,
        tasks: [
          {
            status_code: 20000,
            path: ["v3"],
            cost: 0,
            result: rows.map((row) =>
              typeof row === "string" ? { model_name: row } : row,
            ),
          },
        ],
      }),
    ),
  );
}

// The catalog is cached per slug for an hour at module level. Moving the clock
// two hours per test makes every test read its own stubbed catalog.
let clock = Date.UTC(2026, 0, 1);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  clock += 2 * 60 * 60 * 1000;
  vi.setSystemTime(clock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("resolveLatestLlmModelName", () => {
  it.each<{
    label: string;
    slug: LlmResponseModelSlug;
    catalog: CatalogRow[];
    expected: string;
  }>([
    {
      label: "latest ChatGPT luna tier over older luna and larger tiers",
      slug: "chat_gpt",
      catalog: [
        "gpt-6.2-sol",
        "gpt-6-sol",
        "gpt-6-luna",
        "gpt-5.6-luna",
        "gpt-5.5",
      ],
      expected: "gpt-6-luna",
    },
    {
      label: "highest plain ChatGPT alias when no luna model is listed",
      slug: "chat_gpt",
      catalog: [
        "o4-mini",
        "gpt-5.6-terra",
        "gpt-5.5",
        "gpt-5.5-2026-04-23",
        "gpt-5-mini",
        "gpt-5",
      ],
      expected: "gpt-5.5",
    },
    {
      label:
        "latest undated Claude sonnet over dated snapshots and other tiers",
      slug: "claude",
      catalog: [
        "claude-opus-6",
        "claude-haiku-5-5",
        "claude-sonnet-5-5-20261001",
        "claude-sonnet-5-5",
        "claude-sonnet-5",
        "claude-sonnet-4-6",
      ],
      expected: "claude-sonnet-5-5",
    },
    {
      label:
        "latest Gemini hydrogen/flash workhorse tier over larger and lite tiers",
      slug: "gemini",
      catalog: [
        "gemini-4-carbon",
        "gemini-4-hydrogen",
        "gemini-3.8-flash",
        "gemini-3.5-flash-lite",
      ],
      expected: "gemini-4-hydrogen",
    },
    {
      label: "latest Gemini flash when no hydrogen tier is listed",
      slug: "gemini",
      catalog: [
        "gemini-3.8-flash",
        "gemini-3.6-flash",
        "gemini-3.5-flash-lite",
      ],
      expected: "gemini-3.8-flash",
    },
    {
      label: "skips catalog models that do not support web search",
      slug: "chat_gpt",
      catalog: [
        { model_name: "gpt-7-luna", web_search_supported: false },
        { model_name: "gpt-6-luna", web_search_supported: true },
      ],
      expected: "gpt-6-luna",
    },
  ])("picks $label", async ({ slug, catalog, expected }) => {
    stubCatalog(catalog);
    await expect(resolveLatestLlmModelName(slug)).resolves.toBe(expected);
  });

  it("falls back to a listed snapshot name when no rule matches", async () => {
    stubCatalog(["sonar-pro", "sonar"]);
    await expect(resolveLatestLlmModelName("perplexity")).resolves.toBe(
      "sonar-pro",
    );
  });

  it.each<{ label: string; catalog: CatalogRow[] }>([
    {
      label: "only lists web-search-unsupported models",
      catalog: [{ model_name: "gpt-6-luna", web_search_supported: false }],
    },
    {
      label: "lists no matching preferred or snapshot model",
      catalog: [
        { model_name: "gpt-6-luna", web_search_supported: false },
        { model_name: "gpt-7-astra", web_search_supported: true },
      ],
    },
  ])("throws when a live catalog $label", async ({ catalog }) => {
    stubCatalog(catalog);
    await expect(resolveLatestLlmModelName("chat_gpt")).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
    });
  });

  it("uses the static snapshot when the catalog endpoint is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockRejectedValue(new Error("upstream down")),
    );

    await expect(resolveLatestLlmModelName("claude")).resolves.toBe(
      "claude-sonnet-5-5",
    );
    await expect(
      isKnownLlmModelName("claude", "claude-sonnet-4-0"),
    ).resolves.toBe(false);
  });
});
