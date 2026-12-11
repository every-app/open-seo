import { describe, expect, it, vi } from "vitest";
import { createUmamiClient } from "./umamiClient";

const range = { startDate: "2026-11-13", endDate: "2026-12-10" };
const counts = (visits: number) => ({ visitors: visits, visits });

function umami(routes: Record<string, unknown>) {
  const fetcher = vi.fn((url: string) => {
    const { pathname, searchParams } = new URL(url);
    const key = [
      pathname,
      searchParams.get("type"),
      searchParams.get("referrer"),
    ]
      .filter(Boolean)
      .join("|");
    return Promise.resolve(
      Response.json(routes[key] ?? { error: key }, {
        status: key in routes ? 200 : 404,
      }),
    );
  });
  const client = createUmamiClient({
    baseUrl: "https://umami.test",
    websiteId: "site-1",
    username: "u",
    password: "p",
    fetcher,
  });
  return { client, fetcher };
}

const site = "/api/websites/site-1";
const routes = {
  "/api/auth/login": { token: "t" },
  [`${site}/metrics|referrer`]: [
    { x: "www.google.com", y: 100 },
    { x: "bing.com", y: 20 },
    { x: "chatgpt.com", y: 5 },
    { x: "facebook.com", y: 300 },
  ],
  [`${site}/stats|www.google.com`]: { ...counts(100), comparison: counts(50) },
  [`${site}/stats|bing.com`]: { ...counts(20), comparison: counts(10) },
  [`${site}/stats|chatgpt.com`]: counts(5),
  [`${site}/metrics|entry|www.google.com`]: [
    { x: "/a", y: 70 },
    { x: "/b", y: 30 },
  ],
  [`${site}/metrics|entry|bing.com`]: [{ x: "/a", y: 20 }],
};

describe("createUmamiClient", () => {
  it("sums search engines, keeps AI assistants out of the totals", async () => {
    const { client } = umami(routes);
    const overview = await client.getOrganicOverview(range, range);
    expect(overview.current).toEqual({
      visitors: 120,
      visits: 120,
      pageviews: null,
      bounceRate: null,
      avgVisitDurationSeconds: null,
    });
    expect(overview.previous?.visits).toBe(60);
    expect(overview.searchEngines.map((row) => row.source)).toEqual([
      "www.google.com",
      "bing.com",
    ]);
    expect(overview.aiAssistants.map((row) => row.source)).toEqual([
      "chatgpt.com",
    ]);
  });

  it("lists the websites the account can read", async () => {
    const { client } = umami({
      "/api/auth/login": { token: "t" },
      "/api/websites": { data: [{ id: "w1", domain: "example.com" }] },
    });
    expect(await client.listSites()).toEqual([
      { id: "w1", domain: "example.com" },
    ]);
  });

  it("merges entry pages across engines, biggest first", async () => {
    const { client } = umami(routes);
    expect(await client.getOrganicLandingPages(range, 10)).toEqual([
      { page: "/a", visitors: 90, visits: null },
      { page: "/b", visitors: 30, visits: null },
    ]);
  });

  it("explains a rejected login without echoing the credentials", async () => {
    const fetcher = vi.fn(() =>
      Promise.resolve(Response.json({}, { status: 401 })),
    );
    const client = createUmamiClient({
      baseUrl: "https://umami.test",
      websiteId: "site-1",
      username: "someone",
      password: "hunter2",
      fetcher,
    });
    await expect(client.verify()).rejects.toThrow(
      "Umami rejected the username or password.",
    );
  });
});
