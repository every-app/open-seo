import { expect, it, vi } from "vitest";

vi.mock("@/server/lib/runtime-env", () => ({
  // AUTH_MODE unset: the deployment holds the DataForSEO key.
  getOptionalEnvValue: vi.fn(async () => undefined),
  getRequiredEnvValue: vi.fn(async () => "test-api-key"),
}));

import { resolveGotoUrls } from "@/server/lib/dataforseo/appendix";

it("maps each goto URL to its page, leaves out one it couldn't resolve, and reports the charge", async () => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      status_code: 20000,
      tasks: [
        {
          status_code: 20000,
          path: ["v3", "appendix", "goto_url_converter"],
          cost: 0.001,
          result: [
            {
              goto: "https://google.com/goto?url=a",
              url: "https://example.com/page",
            },
            { goto: "https://google.com/goto?url=b", url: null },
          ],
        },
      ],
    }),
  );
  vi.stubGlobal("fetch", fetchMock);

  const urls = [
    "https://google.com/goto?url=a",
    "https://google.com/goto?url=b",
  ];
  const resolved = await resolveGotoUrls({ gotoUrls: urls });

  expect([...resolved.data]).toEqual([
    ["https://google.com/goto?url=a", "https://example.com/page"],
  ]);
  expect(resolved.billing).toEqual({
    path: ["v3", "appendix", "goto_url_converter"],
    costUsd: 0.001,
  });
  expect(fetchMock).toHaveBeenCalledWith(
    expect.stringContaining("/v3/appendix/goto_url_converter"),
    expect.objectContaining({
      body: JSON.stringify([{ goto_urls: urls }]),
    }),
  );
});
