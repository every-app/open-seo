import { beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { getBacklinksProfileTool as profile } from "./get-backlinks-profile";
import { getBacklinksOverviewTool as overview } from "./get-backlinks-overview";
import { makeToolContext, textContent } from "./tool-test-support";

const mocks = vi.hoisted(() => ({
  mozEnabled: vi.fn(),
  linksPage: vi.fn(),
  overview: vi.fn(),
  linkingDomainsPage: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: { getAccessibleProject: async () => ({ id: "p" }) },
}));
vi.mock("@/server/lib/moz/config", () => ({ mozEnabled: mocks.mozEnabled }));
vi.mock("@/server/features/backlinks/services/MozBacklinksService", () => ({
  MozBacklinksService: mocks,
}));

const context = makeToolContext();
const lookup = { projectId: "p", target: "example.com" };
const link = {
  sourceUrl: "https://site.org/blog",
  sourceDomain: "site.org",
  sourcePageAuthority: 42,
  sourceDomainAuthority: 65,
  sourceSpamScore: 0,
  targetUrl: "https://example.com/",
  anchorText: "Example",
  nofollow: true,
  firstSeen: null,
  lastSeen: "2026-01-01",
  lostAt: "2026-02-10",
  redirect: false,
};
const page = {
  displayTarget: lookup.target,
  scope: "domain",
  nextCursor: "more",
};

function search(options: object) {
  return profile.handler(
    z.object(profile.config.inputSchema).parse({ ...lookup, ...options }),
    context,
  );
}

beforeEach(() => {
  mocks.mozEnabled.mockResolvedValue(true);
  mocks.linksPage.mockResolvedValue({ ...page, rows: [link] });
});

it("filters before grouping hosts and returns the shared profile fields by default", async () => {
  mocks.linksPage.mockResolvedValue({
    ...page,
    rows: [
      { ...link, sourceUrl: "https://site.org/blog/ads" },
      { ...link, sourcePageAuthority: null },
      { ...link, sourceSpamScore: 61 },
      link,
      { ...link, sourceUrl: "https://site.org/blog/other" },
      { ...link, sourceUrl: "https://www.site.org/blog" },
      { ...link, sourceUrl: "https://news.site.org/blog" },
    ],
  });
  const result = await search({
    status: "lost",
    filters: {
      include: "post+BLOG",
      exclude: "ads",
      minPageAuthority: 42,
      minDomainRank: 65,
      maxSpamScore: 60,
      domainFrom: "site.org",
    },
  });
  const data = profile.config.outputSchema.parse(result.structuredContent);
  expect(data).toMatchObject({
    provider: "moz",
    backlinks: {
      hasMore: true,
      nextCursor: "more",
      totalCount: null,
      pageSize: 50,
      rows: [
        {
          urlFrom: link.sourceUrl,
          domainFrom: "site.org",
          urlTo: link.targetUrl,
          anchor: "Example",
          isDofollow: false,
          rank: null,
          pageFromRank: 42,
          domainFromRank: 65,
          spamScore: 0,
          isLost: true,
          isBroken: null,
        },
      ],
    },
  });
  expect(textContent(result)).toContain(
    "Example | https://example.com/ | nofollow | 65 | 42",
  );
});

it("keeps the exact source hostname when grouping and filtering", async () => {
  const www = { ...link, sourceUrl: "https://www.site.org/blog" };
  mocks.linksPage.mockResolvedValue({ ...page, rows: [link, www, www] });
  const grouped = await search({});
  expect(
    grouped.structuredContent?.backlinks.rows.map((row) => row.domainFrom),
  ).toEqual(["site.org", "www.site.org"]);
  const filtered = await search({ filters: { domainFrom: "www.site.org" } });
  expect(filtered.structuredContent?.backlinks.rows).toMatchObject([
    { urlFrom: www.sourceUrl },
  ]);
});

it("keeps the cursor when local filtering empties a batch without spending another request", async () => {
  const result = await search({
    cursor: "start",
    filters: { minDomainRank: 70 },
  });
  expect(result.structuredContent?.backlinks).toMatchObject({
    rows: [],
    hasMore: true,
    nextCursor: "more",
  });
  expect(mocks.linksPage).toHaveBeenCalledTimes(1);
});

it("rejects an explicit nested subdomain range before querying Moz", async () => {
  const request = {
    ...lookup,
    target: "news.example.com",
    scope: "subdomains" as const,
  };
  await expect(search(request)).rejects.toThrow(/dataforseo/);
  await expect(overview.handler(request, context)).rejects.toThrow(
    /dataforseo/,
  );
  expect(mocks.linksPage).not.toHaveBeenCalled();
  expect(mocks.overview).not.toHaveBeenCalled();
  expect(mocks.linkingDomainsPage).not.toHaveBeenCalled();
});

it("keeps a host-only query on the apex even when the index includes child hosts", async () => {
  mocks.linksPage.mockResolvedValue({
    ...page,
    rows: [{ ...link, targetUrl: "https://shop.example.com/" }, link],
  });
  const result = await search({ scope: "domain" });
  expect(result.structuredContent?.backlinks.rows).toMatchObject([
    { urlTo: link.targetUrl },
  ]);
  mocks.overview.mockResolvedValue({
    ...page,
    target: lookup.target,
    metrics: { linkingDomains: 5 },
    trends: [],
    newLostTrends: [],
  });
  const totals = await overview.handler(
    { ...lookup, scope: "domain" },
    context,
  );
  expect(
    totals.structuredContent?.overview.overview.summary.referringDomains,
  ).toBe(5);
  expect(totals.structuredContent?.referringDomains).toBeUndefined();
  expect(mocks.linkingDomainsPage).not.toHaveBeenCalled();
});

it("rejects incompatible filters and disabled providers before any lookup", async () => {
  await expect(search({ filters: { minLinkAuthority: 0 } })).rejects.toThrow(
    /link authority/i,
  );
  mocks.mozEnabled.mockResolvedValue(false);
  await expect(search({ provider: "moz" })).rejects.toThrow(/unavailable/i);
  expect(mocks.linksPage).not.toHaveBeenCalled();
});

it("keeps page counts separate from individual links in the summary, history and domain sample", async () => {
  mocks.overview.mockResolvedValue({
    ...page,
    target: lookup.target,
    fetchedAt: "2026-01-01",
    historyErrorCode: null,
    metrics: {
      domainAuthority: 70,
      pageAuthority: 40,
      linkingDomains: 10,
      lostLinkingDomains: null,
      externalLinks: 15,
      spamScore: 1,
    },
    trends: [
      { date: "2026-01-01", backlinks: 12, referringDomains: 8, rank: 69 },
    ],
    newLostTrends: [
      {
        date: "2026-01-01",
        newBacklinks: 2,
        lostBacklinks: 1,
        newReferringDomains: 1,
        lostReferringDomains: 0,
      },
    ],
  });
  mocks.linkingDomainsPage.mockResolvedValue({
    ...page,
    rows: [
      {
        domain: "site.org",
        linkingPages: 4,
        domainAuthority: 65,
        spamScore: 0,
      },
    ],
  });
  const result = await overview.handler(lookup, context);
  const data = overview.config.outputSchema.parse(result.structuredContent);
  expect(data).toMatchObject({
    overview: {
      overview: {
        summary: {
          referringDomains: 10,
          referringPages: 15,
          backlinks: null,
          rank: 70,
        },
        trends: [{ referringPages: 12, backlinks: null, rank: 69 }],
        newLostTrends: [
          { newReferringPages: 2, lostReferringPages: 1, newBacklinks: null },
        ],
      },
    },
    referringDomains: {
      rows: [
        { domain: "site.org", referringPages: 4, backlinks: null, rank: 65 },
      ],
    },
  });
  expect(textContent(result)).toMatch(
    /referring domains: 10\n- linking pages: 15\n- domain authority: 70/,
  );
});
