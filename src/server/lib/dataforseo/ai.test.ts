import { expect, it, vi } from "vitest";
import { fetchLlmResponse } from "@/server/lib/dataforseo/ai";

vi.mock("@/server/lib/runtime-env", () => ({
  // AUTH_MODE unset: the deployment holds the DataForSEO key.
  getOptionalEnvValue: vi.fn(async () => undefined),
  getRequiredEnvValue: vi.fn(async () => "test-api-key"),
}));
vi.mock("@/server/lib/dataforseo/llm-models", () => ({
  isKnownLlmModelName: async () => true,
}));

const model = {
  modelSlug: "claude",
  modelName: "claude-sonnet-5",
  userPrompt: "Which SEO tools?",
  webSearch: false,
} as const;

it.each([
  { status: 402, body: { cost: 0.002 } },
  { status: 200, body: { status_code: 40200, cost: 0.002 } },
  {
    status: 200,
    body: { status_code: 20000, tasks: [{ status_code: 40200, cost: 0.002 }] },
  },
])(
  "keeps the reported model cost on a classified error %#",
  async ({ status, body }) => {
    vi.stubGlobal("fetch", async () => Response.json(body, { status }));
    await expect(fetchLlmResponse(model)).rejects.toMatchObject({
      code: "AI_SEARCH_BILLING_ISSUE",
      details: { chargedUsd: "0.002" },
    });
  },
);

it("uses the reported model charge when the task omits billing metadata", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({
      status_code: 20000,
      cost: 0.002,
      tasks: [
        { status_code: 20000, result: [{ model_name: model.modelName }] },
      ],
    }),
  );
  await expect(fetchLlmResponse(model)).resolves.toMatchObject({
    billing: { costUsd: 0.002 },
  });
});

it("never replays a billed llm_responses call on a 5xx (a retry could double-charge)", async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response("upstream error", { status: 502 }));
  vi.stubGlobal("fetch", fetchMock);

  await expect(fetchLlmResponse(model)).rejects.toMatchObject({
    code: "UPSTREAM_UNAVAILABLE",
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
