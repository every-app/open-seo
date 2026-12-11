import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import { requestJson } from "./http";
import { classifySource } from "./searchSources";
import type {
  AnalyticsClient,
  DateRange,
  FetchLike,
  LandingPageRow,
  SourceRow,
  Totals,
} from "./types";

const TOTAL_METRICS = [
  "visitors",
  "visits",
  "pageviews",
  "bounce_rate",
  "visit_duration",
] as const;
const ZERO_TOTALS: Totals = {
  visitors: 0,
  visits: 0,
  pageviews: 0,
  bounceRate: null,
  avgVisitDurationSeconds: null,
};

const v2Schema = z.object({
  results: z.array(
    z.object({
      metrics: z.array(z.number().nullable()),
      dimensions: z.array(z.string()),
    }),
  ),
});
const v1AggregateSchema = z.object({
  results: z.record(z.string(), z.object({ value: z.number().nullable() })),
});
const v1SitesSchema = z.object({
  sites: z.array(z.object({ domain: z.string() })),
});
const v1BreakdownSchema = z.object({
  results: z.array(z.record(z.string(), z.union([z.string(), z.number()]))),
});

function toTotals(metrics: ReadonlyArray<number | null>): Totals {
  const [visitors, visits, pageviews, bounceRate, duration] = metrics;
  return {
    visitors: visitors ?? 0,
    visits: visits ?? 0,
    pageviews: pageviews ?? 0,
    // Plausible reports a percentage; the rest of OpenSEO uses fractions.
    bounceRate: bounceRate == null ? null : bounceRate / 100,
    avgVisitDurationSeconds: duration ?? null,
  };
}

/**
 * Plausible's Stats API v2 (POST /api/v2/query), with the v1 endpoints as a
 * fallback for self-hosted versions that predate it. v2 reads the "Organic
 * Search" channel; v1 has no channels, so it filters on the search-engine
 * sources found in the range.
 */
export function createPlausibleClient(input: {
  baseUrl: string;
  siteId: string;
  apiKey: string;
  fetcher?: FetchLike;
}): AnalyticsClient {
  const fetcher = input.fetcher ?? fetch;
  const headers = {
    authorization: `Bearer ${input.apiKey}`,
    "content-type": "application/json",
  };
  let useV1 = false;

  /** The parsed body, or null when the instance has no such endpoint. */
  async function call<T>(
    request: { path: string; body?: unknown },
    schema: z.ZodType<T>,
  ): Promise<T | null> {
    const { status, body } = await requestJson(
      fetcher,
      `${input.baseUrl}${request.path}`,
      request.body === undefined
        ? { headers }
        : { method: "POST", headers, body: JSON.stringify(request.body) },
    );
    if (status === 404) return null;
    const parsed = schema.safeParse(body);
    if (parsed.success) return parsed.data;
    if ([400, 401, 403].includes(status)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Plausible rejected the API key, or the key can't read that site.",
      );
    }
    throw new AppError(
      "UPSTREAM_UNAVAILABLE",
      "Plausible returned an unexpected response.",
    );
  }

  const organic = [["is", "visit:channel", ["Organic Search"]]];

  async function queryV2(body: {
    metrics: string[];
    range: DateRange;
    dimension?: string;
    filters?: unknown[];
    limit?: number;
  }) {
    const result = await call(
      {
        path: "/api/v2/query",
        body: {
          site_id: input.siteId,
          metrics: body.metrics,
          date_range: [body.range.startDate, body.range.endDate],
          dimensions: body.dimension ? [body.dimension] : [],
          filters: body.filters ?? [],
          order_by: [["visitors", "desc"]],
          pagination: { limit: body.limit ?? 100 },
        },
      },
      v2Schema,
    );
    if (!result) useV1 = true;
    return result?.results ?? null;
  }

  function v1Params(range: DateRange, filterSources?: string[]) {
    return {
      site_id: input.siteId,
      period: "custom",
      date: `${range.startDate},${range.endDate}`,
      ...(filterSources
        ? { filters: `visit:source==${filterSources.join("|")}` }
        : {}),
    };
  }

  async function aggregateV1(range: DateRange, sources: string[]) {
    if (sources.length === 0) return ZERO_TOTALS;
    const params = new URLSearchParams({
      ...v1Params(range, sources),
      metrics: TOTAL_METRICS.join(","),
    });
    const result = await call(
      { path: `/api/v1/stats/aggregate?${params}` },
      v1AggregateSchema,
    );
    if (!result) throw notPlausible();
    return toTotals(
      TOTAL_METRICS.map((name) => result.results[name]?.value ?? null),
    );
  }

  async function breakdownV1(
    range: DateRange,
    property: string,
    metrics: string[],
    limit: number,
    sources?: string[],
  ) {
    const params = new URLSearchParams({
      ...v1Params(range, sources),
      property,
      metrics: metrics.join(","),
      limit: String(limit),
    });
    const result = await call(
      { path: `/api/v1/stats/breakdown?${params}` },
      v1BreakdownSchema,
    );
    if (!result) throw notPlausible();
    return result.results;
  }

  /** Every source in the range with its traffic, classified by the caller. */
  async function sourceRows(range: DateRange): Promise<SourceRow[]> {
    const metrics = ["visitors", "visits", "pageviews"];
    const rows = useV1
      ? null
      : await queryV2({ metrics, range, dimension: "visit:source" });
    if (rows) {
      return rows.map((row) => ({
        source: row.dimensions[0] ?? "",
        visitors: row.metrics[0] ?? 0,
        visits: row.metrics[1] ?? 0,
        pageviews: row.metrics[2] ?? 0,
      }));
    }
    const v1 = await breakdownV1(range, "visit:source", metrics, 100);
    return v1.map((row) => ({
      source: String(row.source ?? ""),
      visitors: Number(row.visitors ?? 0),
      visits: Number(row.visits ?? 0),
      pageviews: Number(row.pageviews ?? 0),
    }));
  }

  async function organicTotals(range: DateRange, engines: string[]) {
    const rows = useV1
      ? null
      : await queryV2({
          metrics: [...TOTAL_METRICS],
          range,
          filters: organic,
        });
    if (rows) return rows[0] ? toTotals(rows[0].metrics) : ZERO_TOTALS;
    return aggregateV1(range, engines);
  }

  const searchNames = (rows: SourceRow[]) =>
    rows.filter((row) => classifySource(row.source) === "search");

  return {
    async verify() {
      const rows = await queryV2({
        metrics: ["visitors"],
        range: { startDate: isoDay(-1), endDate: isoDay(-1) },
        limit: 1,
      });
      if (!rows) {
        await sourceRows({ startDate: isoDay(-1), endDate: isoDay(-1) });
      }
    },

    async listSites() {
      const result = await call(
        { path: "/api/v1/sites?limit=100" },
        v1SitesSchema,
      );
      // Only some keys may use the Sites API; a 404 or a refusal means "no list".
      return (
        result?.sites.map((site) => ({
          id: site.domain,
          domain: site.domain,
        })) ?? null
      );
    },

    async getOrganicOverview(range, previous) {
      const sources = await sourceRows(range);
      const searchEngines = searchNames(sources);
      const engineNames = searchEngines.map((row) => row.source);
      const [current, previousTotals] = await Promise.all([
        organicTotals(range, engineNames),
        // The previous period's engines can differ, so v1 asks for this
        // period's names only; that is the comparison the report promises.
        organicTotals(previous, engineNames),
      ]);
      return {
        current,
        previous: previousTotals,
        searchEngines,
        aiAssistants: sources.filter(
          (row) => classifySource(row.source) === "ai",
        ),
      };
    },

    async getOrganicLandingPages(range, limit) {
      const metrics = ["visitors", "visits"];
      const rows = useV1
        ? null
        : await queryV2({
            metrics,
            range,
            dimension: "visit:entry_page",
            filters: organic,
            limit,
          });
      if (rows) {
        return rows.map(
          (row): LandingPageRow => ({
            page: row.dimensions[0] ?? "",
            visitors: row.metrics[0] ?? 0,
            visits: row.metrics[1] ?? 0,
          }),
        );
      }
      const engines = searchNames(await sourceRows(range)).map(
        (row) => row.source,
      );
      if (engines.length === 0) return [];
      const v1 = await breakdownV1(
        range,
        "visit:entry_page",
        metrics,
        limit,
        engines,
      );
      return v1.map(
        (row): LandingPageRow => ({
          page: String(row.entry_page ?? ""),
          visitors: Number(row.visitors ?? 0),
          visits: Number(row.visits ?? 0),
        }),
      );
    },
  };
}

function notPlausible() {
  return new AppError(
    "VALIDATION_ERROR",
    "This doesn't look like a Plausible server.",
  );
}

function isoDay(offsetDays: number): string {
  return new Date(Date.now() + offsetDays * 86_400_000)
    .toISOString()
    .slice(0, 10);
}
