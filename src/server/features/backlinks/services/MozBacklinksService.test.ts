import { beforeEach, describe, expect, it, vi } from "vitest";

const { siteOverviewMock, linksMock, topPagesMock } = vi.hoisted(() => ({
  siteOverviewMock: vi.fn(),
  linksMock: vi.fn(),
  topPagesMock: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: { MOZ_API_TOKEN: "test" } }));
vi.mock("@/server/lib/r2-cache", () => ({
  buildCacheKey: vi.fn(
    async (prefix: string, params: Record<string, unknown>) =>
      `${prefix}:${JSON.stringify(params)}`,
  ),
}));

vi.mock("@/server/lib/moz/client", () => ({
  createMozClient: vi.fn(() => ({
    siteOverview: siteOverviewMock,
    links: linksMock,
    linkingDomains: vi.fn(),
    topPages: topPagesMock,
  })),
}));

import { AppError } from "@/server/lib/errors";
import { createMozBacklinksService } from "@/server/features/backlinks/services/MozBacklinksService";

const billingCustomer = {
  organizationId: "org_123",
  userId: "user_123",
  userEmail: "team@example.com",
};

// One site_metrics object carries the counts for all three levels; the scope
// decides which family the overview reads.
const levelCounts = {
  external_pages_to_page: 1,
  root_domains_to_page: 2,
  external_pages_to_subdomain: 10,
  root_domains_to_subdomain: 20,
  external_pages_to_root_domain: 100,
  root_domains_to_root_domain: 200,
};

/** "2025-01" for 0, counting forward across the year boundary. */
function monthLabel(offset: number): string {
  return new Date(Date.UTC(2025, offset, 1)).toISOString().slice(0, 7);
}

const cache = new Map<string, string>();
const service = createMozBacklinksService({
  async get(key) {
    const raw = cache.get(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  },
  async set(key, data) {
    cache.set(key, JSON.stringify(data));
  },
  async delete(key) {
    cache.delete(key);
  },
});

beforeEach(() => {
  cache.clear();
  siteOverviewMock.mockResolvedValue({
    metrics: levelCounts,
    histories: {},
    historyErrorCode: null,
  });
  linksMock.mockResolvedValue({ links: [], nextToken: null });
  topPagesMock.mockResolvedValue({ pages: [], nextToken: null });
});

describe("overview", () => {
  it.each([
    {
      scope: "subdomains" as const,
      target: "example.com",
      level: "root_domain",
      externalLinks: 100,
      linkingDomains: 200,
    },
    {
      scope: "domain" as const,
      target: "example.com",
      level: "subdomain",
      externalLinks: 10,
      linkingDomains: 20,
    },
    {
      scope: "exact_url" as const,
      target: "example.com/blog",
      level: "page",
      externalLinks: 1,
      linkingDomains: 2,
    },
  ])(
    "reads the $level counts and histories for the $scope scope",
    async ({ scope, target, level, externalLinks, linkingDomains }) => {
      const overview = await service.overview(
        { target, scope },
        billingCustomer,
      );

      expect(overview.metrics).toMatchObject({ externalLinks, linkingDomains });
      const metrics = [
        `external_pages_to_${level}`,
        `root_domains_to_${level}`,
      ];
      expect(siteOverviewMock).toHaveBeenCalledWith(
        expect.objectContaining({
          valuesFor: [
            ...metrics,
            level === "page" ? "page_authority" : "domain_authority",
          ],
          deltasFor: metrics,
        }),
      );
    },
  );

  it("counts nofollow pages from the same external sources as linking pages", async () => {
    siteOverviewMock.mockResolvedValue({
      metrics: {
        ...levelCounts,
        nofollow_pages_to_root_domain: 50,
        external_nofollow_pages_to_root_domain: 4,
      },
      histories: {},
      historyErrorCode: null,
    });
    const result = await service.overview(
      { target: "example.com" },
      billingCustomer,
    );
    expect(result.metrics.nofollowLinks).toBe(4);
  });

  it("reads Moz's no-data sentinels as missing values", async () => {
    // Moz sends -1 for an unscored site and 0 for an uncrawled page.
    siteOverviewMock.mockResolvedValue({
      metrics: { ...levelCounts, spam_score: -1, http_code: 0 },
      historyErrorCode: null,
      histories: {},
    });

    const overview = await service.overview(
      { target: "example.com" },
      billingCustomer,
    );

    expect(overview.metrics.spamScore).toBeNull();
    expect(overview.metrics.httpCode).toBeNull();
  });

  it("keeps the last 12 months as first-of-month dates and zero-fills missing deltas", async () => {
    const months = Array.from({ length: 13 }, (_, index) => monthLabel(index));
    siteOverviewMock.mockResolvedValue({
      metrics: levelCounts,
      historyErrorCode: null,
      histories: {
        monthly_history_values: [
          {
            metric_name: "domain_authority",
            metric_values: [{ date: "2026-01", value: 37 }],
          },
          {
            metric_name: "external_pages_to_root_domain",
            metric_values: months.map((date, index) => ({
              date,
              value: index,
            })),
          },
        ],
        monthly_history_deltas: [
          {
            metric_name: "external_pages_to_root_domain",
            metric_deltas: { gained: [{ date: "2026-01", count: 7 }] },
          },
          {
            metric_name: "root_domains_to_root_domain",
            metric_deltas: { lost: [{ date: "2026-01", count: 2 }] },
          },
        ],
      },
    });

    const overview = await service.overview(
      { target: "example.com" },
      billingCustomer,
    );

    expect(overview.trends).toHaveLength(12);
    expect(overview.trends[0]).toEqual({
      date: "2025-02-01",
      backlinks: 1,
      referringDomains: null,
      rank: null,
    });
    expect(overview.trends.at(-1)).toEqual({
      date: "2026-01-01",
      backlinks: 12,
      referringDomains: null,
      rank: 37,
    });
    expect(overview.newLostTrends[0]).toEqual({
      date: "2025-02-01",
      newBacklinks: 0,
      lostBacklinks: 0,
      newReferringDomains: 0,
      lostReferringDomains: 0,
    });
    expect(overview.newLostTrends.at(-1)).toEqual({
      date: "2026-01-01",
      newBacklinks: 7,
      lostBacklinks: 0,
      newReferringDomains: 0,
      lostReferringDomains: 2,
    });
  });

  it("keeps current counts when history fails and leaves the lookup retryable", async () => {
    siteOverviewMock.mockResolvedValueOnce({
      metrics: levelCounts,
      histories: null,
      historyErrorCode: "RATE_LIMITED",
    });
    const target = { target: "example.com" };
    const partial = await service.overview(target, billingCustomer);
    expect(partial).toMatchObject({
      metrics: { linkingDomains: 200 },
      historyErrorCode: "RATE_LIMITED",
      trends: [],
    });
    expect(
      (await service.overview(target, billingCustomer)).historyErrorCode,
    ).toBeNull();
  });

  it("serves a repeat lookup from the organization's cache", async () => {
    await service.overview({ target: "example.com" }, billingCustomer);
    await service.overview({ target: "example.com" }, billingCustomer);
    expect(siteOverviewMock).toHaveBeenCalledTimes(1);

    await service.overview(
      { target: "example.com" },
      { ...billingCustomer, organizationId: "org_456" },
    );
    expect(siteOverviewMock).toHaveBeenCalledTimes(2);
  });
});

describe("linksPage", () => {
  it("forwards sort, filters, target level, and cursor to Moz and maps the rows", async () => {
    linksMock.mockResolvedValue({
      links: [
        {
          source_site_metrics: {
            page: "blog.example/post",
            root_domain: "blog.example",
          },
          target_site_metrics: { page: "example.com/" },
          date_disappeared: "2026-03-01",
        },
        {
          // Lost once, then found again.
          source_site_metrics: {
            page: "news.example/story",
            root_domain: "news.example",
          },
          target_site_metrics: { page: "example.com/" },
          date_disappeared: "2025-05-07",
          date_last_seen: "2026-09-29",
        },
      ],
      nextToken: null,
    });

    const page = await service.linksPage(
      {
        target: "example.com",
        limit: 50,
        sortField: "domainAuthority",
        follow: "nofollow",
        status: "lost",
        cursor: "abc",
      },
      billingCustomer,
    );

    expect(linksMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sort: "source_domain_authority",
        filters: ["external", "nofollow", "deleted"],
        scope: "domain",
        token: "abc",
      }),
    );
    expect(page.nextCursor).toBeNull();
    expect(page.rows[0]).toMatchObject({
      sourceUrl: "https://blog.example/post",
      lostAt: "2026-03-01",
    });
    expect(page.rows[1]?.lostAt).toBeNull();
  });

  it("rejects a malformed first page before writing it to the cache", async () => {
    linksMock.mockResolvedValueOnce({ links: [], nextToken: 42 });
    await expect(
      service.linksPage(
        {
          target: "example.com",
          limit: 50,
          sortField: "pageAuthority",
          status: "live",
        },
        billingCustomer,
      ),
    ).rejects.toMatchObject({ code: "INTERNAL_ERROR" });
    expect(cache.size).toBe(0);
  });

  it("drops the cached first page when Moz rejects its cursor", async () => {
    const input = {
      target: "example.com",
      limit: 50,
      sortField: "pageAuthority",
      status: "live",
    } as const;
    linksMock.mockResolvedValueOnce({ links: [], nextToken: "stale" });
    await service.linksPage(input, billingCustomer);
    expect(cache.size).toBe(1);

    linksMock.mockRejectedValueOnce(new AppError("MOZ_CURSOR_EXPIRED", "gone"));
    await expect(
      service.linksPage({ ...input, cursor: "stale" }, billingCustomer),
    ).rejects.toMatchObject({ code: "MOZ_CURSOR_EXPIRED" });
    expect(cache.size).toBe(0);
  });
});

describe("topPagesPage", () => {
  it("refuses a single page before any paid call", async () => {
    await expect(
      service.topPagesPage(
        {
          target: "example.com/blog",
          scope: "exact_url",
          limit: 50,
          sortField: "pageAuthority",
        },
        billingCustomer,
      ),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Top pages need Domain or Subdomains scope.",
    });
    expect(topPagesMock).not.toHaveBeenCalled();
  });

  it("maps a status bucket to the Moz filter", async () => {
    await service.topPagesPage(
      {
        target: "example.com",
        limit: 50,
        sortField: "pageAuthority",
        status: "4xx",
      },
      billingCustomer,
    );

    expect(topPagesMock).toHaveBeenCalledWith(
      expect.objectContaining({ filter: "status_4xx" }),
    );
  });
});
