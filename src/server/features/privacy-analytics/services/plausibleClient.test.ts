import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createPlausibleClient } from "./plausibleClient";

const range = { startDate: "2026-11-13", endDate: "2026-12-10" };

function plausible(handler: (path: string, body: unknown) => Response) {
  const fetcher = vi.fn((url: string, init?: RequestInit) => {
    const parsed = new URL(url);
    return Promise.resolve(
      handler(parsed.pathname + parsed.search, requestBody(init?.body)),
    );
  });
  return {
    fetcher,
    client: createPlausibleClient({
      baseUrl: "https://plausible.test",
      siteId: "example.com",
      apiKey: "k",
      fetcher,
    }),
  };
}

const queryBody = z.looseObject({
  dimensions: z.array(z.string()),
  filters: z.array(z.unknown()),
});
const requestBody = (body: unknown): unknown =>
  typeof body === "string" ? JSON.parse(body) : undefined;

const notFound = () => new Response("<html></html>", { status: 404 });

const v2 = (_path: string, body: unknown) => {
  const query = queryBody.parse(body);
  if (query.dimensions[0] === "visit:source") {
    return Response.json({
      results: [
        { dimensions: ["Google"], metrics: [90, 100, 200] },
        { dimensions: ["Direct / None"], metrics: [500, 600, 900] },
        { dimensions: ["chatgpt.com"], metrics: [4, 4, 8] },
      ],
    });
  }
  if (query.dimensions[0] === "visit:entry_page") {
    return Response.json({
      results: [{ dimensions: ["/a"], metrics: [60, 70] }],
    });
  }
  return Response.json({
    results: [{ dimensions: [], metrics: [90, 100, 200, 74, 99] }],
  });
};

describe("createPlausibleClient v2", () => {
  it("reads the Organic Search channel and normalizes bounce rate", async () => {
    const { client, fetcher } = plausible(v2);
    const overview = await client.getOrganicOverview(range, range);
    expect(overview.current).toEqual({
      visitors: 90,
      visits: 100,
      pageviews: 200,
      bounceRate: 0.74,
      avgVisitDurationSeconds: 99,
    });
    expect(overview.searchEngines.map((row) => row.source)).toEqual(["Google"]);
    expect(overview.aiAssistants.map((row) => row.source)).toEqual([
      "chatgpt.com",
    ]);
    const totalsBody = queryBody.parse(
      requestBody(fetcher.mock.calls[1]?.[1]?.body),
    );
    expect(totalsBody.filters).toEqual([
      ["is", "visit:channel", ["Organic Search"]],
    ]);
  });

  it("returns entry pages without asking for pageviews", async () => {
    const { client } = plausible(v2);
    expect(await client.getOrganicLandingPages(range, 10)).toEqual([
      { page: "/a", visitors: 60, visits: 70 },
    ]);
  });
});

describe("createPlausibleClient v1 fallback", () => {
  it("filters on the search-engine sources when v2 is missing", async () => {
    const seen: string[] = [];
    const { client } = plausible((path) => {
      seen.push(path);
      if (path.startsWith("/api/v2")) return notFound();
      if (path.includes("breakdown") && path.includes("visit%3Asource")) {
        return Response.json({
          results: [
            { source: "Google", visitors: 90, visits: 100, pageviews: 200 },
            { source: "Direct / None", visitors: 5, visits: 5, pageviews: 5 },
          ],
        });
      }
      return Response.json({
        results: {
          visitors: { value: 90 },
          visits: { value: 100 },
          pageviews: { value: 200 },
          bounce_rate: { value: 50 },
          visit_duration: { value: 30 },
        },
      });
    });
    const overview = await client.getOrganicOverview(range, range);
    expect(overview.current.bounceRate).toBe(0.5);
    expect(
      seen.some((path) => path.includes("filters=visit%3Asource%3D%3DGoogle")),
    ).toBe(true);
  });

  it("returns null when the server has no Sites API", async () => {
    const { client } = plausible(notFound);
    expect(await client.listSites()).toBeNull();
  });

  it("reports a rejected key", async () => {
    const { client } = plausible(() => new Response("{}", { status: 401 }));
    await expect(client.verify()).rejects.toThrow(
      "Plausible rejected the API key",
    );
  });
});
