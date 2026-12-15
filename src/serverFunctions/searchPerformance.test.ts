import { beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import type { GscPerformanceInput } from "@/server/features/gsc/searchAnalytics";
import {
  exportSearchPerformanceTable,
  getSearchPerformanceDetail,
  getSearchPerformanceOpportunities,
  getSearchPerformanceReport,
  getSearchPerformanceTable,
} from "./searchPerformance";

const { getPerformance } = vi.hoisted(() => ({
  getPerformance:
    vi.fn<(input: GscPerformanceInput) => Promise<{ rows: unknown[] }>>(),
}));
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: { getPerformance },
  GscNotConnectedError: class extends Error {},
  isExpectedGrantFailure: () => false,
}));
vi.mock("@/serverFunctions/middleware", () => ({ requireProjectContext: [] }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      validator: (schema: z.ZodType) => ({
        handler:
          (
            handler: (input: {
              data: unknown;
              context: { projectId: string };
            }) => unknown,
          ) =>
          ({ data }: { data: unknown }) =>
            handler({
              data: schema.parse(data),
              context: { projectId: "authorized-project" },
            }),
      }),
    }),
  }),
}));

const data = {
  projectId: "authorized-project",
  dateRange: "last_28_days" as const,
  country: "SWE",
  device: "MOBILE" as const,
  pageFilter: { operator: "contains" as const, expression: "/collections/" },
  queryFilter: { operator: "equals" as const, expression: "OpenSEO" },
};
const sentFilters = (call: number) =>
  getPerformance.mock.calls[call][0].filters;
const filters = [
  { dimension: "device", operator: "equals", expression: "MOBILE" },
  { dimension: "page", ...data.pageFilter },
  { dimension: "query", ...data.queryFilter },
  { dimension: "country", operator: "equals", expression: "swe" },
];

describe("Search Performance combined filters", () => {
  beforeEach(() => getPerformance.mockResolvedValue({ rows: [] }));

  it("keeps both weeks of a notification fixed across month boundaries", async () => {
    await getSearchPerformanceReport({
      data: { ...data, dateRange: "last_7_days", through: "2026-03-03" },
    });
    expect(
      getPerformance.mock.calls.map(([{ startDate, endDate }]) => [
        startDate,
        endDate,
      ]),
    ).toEqual([
      ["2026-02-25", "2026-03-03"],
      ["2026-02-18", "2026-02-24"],
      ["2026-02-25", "2026-03-03"],
    ]);
  });

  it("applies the same filters to both totals periods, keeping country options available", async () => {
    await getSearchPerformanceReport({ data });
    expect(getPerformance).toHaveBeenCalledTimes(3);
    for (const index of [0, 1]) {
      expect(getPerformance.mock.calls[index][0]).toMatchObject({
        projectId: "authorized-project",
        filters,
      });
    }
    expect(getPerformance.mock.calls[2][0]).toMatchObject({
      dimensions: ["country"],
      filters: filters.slice(0, 3),
    });
  });

  it("fetches opportunities in one scan with custom position bounds and rejects query-less views", async () => {
    getPerformance.mockResolvedValue({
      rows: [
        {
          keys: ["page1-kw", "https://example.com/a"],
          clicks: 3,
          impressions: 200,
          ctr: 0.015,
          position: 4.2,
        },
        {
          keys: ["page2-kw", "https://example.com/b"],
          clicks: 1,
          impressions: 500,
          ctr: 0.002,
          position: 14,
        },
      ],
    });

    const result = await getSearchPerformanceOpportunities({
      data: { ...data, minPosition: 4, maxPosition: 10 },
    });
    expect(getPerformance).toHaveBeenCalledTimes(1);
    expect(getPerformance.mock.calls[0][0]).toMatchObject({
      projectId: "authorized-project",
      dimensions: ["query", "page"],
      filters,
      rowLimit: 25000,
    });
    expect(result).toMatchObject({
      connected: true,
      hasMore: false,
      rows: [{ query: "page1-kw", position: 4.2 }],
    });

    expect(() =>
      getSearchPerformanceOpportunities({
        data: { ...data, minPosition: 20, maxPosition: 5 },
      }),
    ).toThrow(/Minimum position/);

    await expect(
      getSearchPerformanceOpportunities({
        data: { ...data, searchScope: "generativeAi" },
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("reads Discover without queries: no striking-distance scan, query filter, or device filter", async () => {
    await getSearchPerformanceReport({
      data: { ...data, searchType: "discover" },
    });

    expect(getPerformance).toHaveBeenCalledTimes(3);
    // Totals for both periods, then the country list; Google rejects a device
    // filter on Discover and it has no queries, so both are dropped everywhere.
    const discoverFilters = [filters[1], filters[3]];
    for (const index of [0, 1]) {
      expect(getPerformance.mock.calls[index][0]).toMatchObject({
        type: "discover",
        dimensions: ["date"],
        filters: discoverFilters,
      });
    }
    expect(getPerformance.mock.calls[2][0]).toMatchObject({
      type: "discover",
      dimensions: ["country"],
      filters: discoverFilters.slice(0, 1),
    });
  });

  it("queries generativeAi on web with device kept, query/brand dropped, and no striking-distance scan", async () => {
    await getSearchPerformanceReport({
      data: { ...data, searchScope: "generativeAi", brand: "BRANDED" },
    });

    // Current daily, previous daily, countries — skips queryPages and brands.
    expect(getPerformance).toHaveBeenCalledTimes(3);
    const aiFilters = [filters[0], filters[1], filters[3]];
    for (const index of [0, 1]) {
      expect(getPerformance.mock.calls[index][0]).toMatchObject({
        type: "web",
        scope: "generativeAi",
        dimensions: ["date"],
        filters: aiFilters,
      });
    }
    expect(getPerformance.mock.calls[2][0]).toMatchObject({
      type: "web",
      scope: "generativeAi",
      dimensions: ["country"],
      filters: [filters[0], filters[1]],
    });
  });

  it("drops generativeAi scope on Google News and rejects query tables on query-less views", async () => {
    await getSearchPerformanceReport({
      data: { ...data, searchType: "googleNews", searchScope: "generativeAi" },
    });
    expect(getPerformance.mock.calls[0][0]).toMatchObject({
      type: "googleNews",
      scope: "overall",
    });

    await expect(
      getSearchPerformanceTable({
        data: {
          ...data,
          searchScope: "generativeAi",
          dimension: "query",
          page: 1,
          pageSize: 25,
        },
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(
      getSearchPerformanceTable({
        data: {
          ...data,
          searchType: "webMultimodal",
          dimension: "query",
          page: 1,
          pageSize: 25,
        },
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it.each(["query", "page"] as const)(
    "keeps %s pagination and exports on the same filtered dataset",
    async (dimension) => {
      await getSearchPerformanceTable({
        data: { ...data, dimension, page: 2, pageSize: 25 },
      });
      await exportSearchPerformanceTable({ data: { ...data, dimension } });
      expect(getPerformance.mock.calls[0][0]).toMatchObject({
        dimensions: [dimension],
        filters,
        startRow: 25,
        rowLimit: 26,
      });
      // The previous period, which each row's change in clicks is read from.
      expect(getPerformance.mock.calls[1][0]).toMatchObject({
        dimensions: [dimension],
        filters,
      });
      expect(getPerformance.mock.calls[2][0]).toMatchObject({
        dimensions: [dimension],
        filters,
        rowLimit: 1000,
      });
    },
  );

  it("opens one page under the other filters, with its URL in place of the page text filter", async () => {
    const key = "https://example.com/collections/mugs";
    await getSearchPerformanceDetail({
      data: { ...data, dimension: "page", key },
    });
    // Both periods' daily rows, then the queries the page ranks for.
    expect(getPerformance).toHaveBeenCalledTimes(3);
    for (const index of [0, 1, 2]) {
      expect(getPerformance.mock.calls[index][0]).toMatchObject({
        filters: [
          filters[0],
          { dimension: "page", operator: "equals", expression: key },
          filters[2],
          filters[3],
        ],
      });
    }
    expect(getPerformance.mock.calls[2][0]).toMatchObject({
      dimensions: ["query"],
    });
  });

  it("filters by brand, but never alongside a query filter", async () => {
    const branded = {
      ...data,
      queryFilter: undefined,
      brand: "BRANDED" as const,
    };
    const brandFilter = {
      dimension: "brandedClassification",
      operator: "equals",
      expression: "BRANDED",
    };
    await getSearchPerformanceReport({ data: branded });
    // Totals for both periods are branded; the split itself covers both sides.
    for (const index of [0, 1]) {
      expect(sentFilters(index)).toContainEqual(brandFilter);
    }
    expect(getPerformance.mock.calls[3][0]).toMatchObject({
      dimensions: ["brandedClassification"],
      filters: [filters[0], filters[1], filters[3]],
    });

    const reportCalls = getPerformance.mock.calls.length;
    await getSearchPerformanceDetail({
      data: { ...branded, dimension: "query", key: "openseo" },
    });
    expect(getPerformance).toHaveBeenCalledTimes(reportCalls + 3);
    for (
      let index = reportCalls;
      index < getPerformance.mock.calls.length;
      index++
    ) {
      expect(sentFilters(index)).not.toContainEqual(brandFilter);
    }
  });

  it("reports the last-page row count instead of a full page for narrow filters", async () => {
    getPerformance.mockResolvedValue({
      rows: [
        {
          keys: ["soundsplitter"],
          clicks: 1,
          impressions: 1,
          ctr: 1,
          position: 6,
        },
      ],
    });
    const result = await getSearchPerformanceTable({
      data: { ...data, dimension: "query", page: 1, pageSize: 25 },
    });
    expect(result).toMatchObject({
      connected: true,
      hasNextPage: false,
      totalCount: 1,
    });
    getPerformance.mockResolvedValue({ rows: [] });
    const empty = await getSearchPerformanceTable({
      data: { ...data, dimension: "query", page: 1, pageSize: 25 },
    });
    expect(empty).toMatchObject({
      connected: true,
      hasNextPage: false,
      totalCount: 0,
    });
  });
});
