import { z } from "zod";
import { AnalyticsMalformedResponseError } from "@/server/lib/analyticsApiErrors";
import {
  requestAnalyticsApi,
  type AnalyticsKeyAuth,
} from "@/server/lib/analyticsKeyRequest";
import {
  isTrustedAnalyticsOrigin,
  screenSelfHostedOrigin,
} from "@/server/lib/selfHostedOrigin";
import { PLAUSIBLE_CLOUD_HOST } from "@/shared/analytics";

const PROVIDER_NAME = "Plausible";

const queryResponseSchema = z.object({
  results: z.array(
    z.object({
      metrics: z.array(z.number().nullable()),
      dimensions: z.array(z.union([z.string(), z.number()])),
    }),
  ),
  meta: z.object({ total_rows: z.number().int().optional() }).optional(),
});

/** One Stats API v2 query, as Plausible takes it. */
type PlausibleQuery = {
  metrics: readonly string[];
  /** Inclusive YYYY-MM-DD days, read in the site's own time zone. */
  dateRange: { startDate: string; endDate: string };
  dimensions?: readonly string[];
  filters?: readonly unknown[];
  orderBy?: readonly [string, "asc" | "desc"][];
  pagination?: { limit: number; offset: number };
};

/** A result row keyed by the query's dimension and metric names. */
export type PlausibleRow = Record<string, string | number | null>;

/**
 * The origin requests go to: Plausible Cloud as is, or a screened Community
 * Edition origin (see screenSelfHostedOrigin).
 */
export async function normalizePlausibleHost(input: string): Promise<string> {
  const trimmed = input.trim().replace(/\/+$/, "");
  if (trimmed === PLAUSIBLE_CLOUD_HOST) return trimmed;
  return screenSelfHostedOrigin(trimmed, PROVIDER_NAME);
}

/**
 * Behind an Every App gateway, the gateway reaches Plausible Cloud or the one
 * Community Edition host it names.
 */
export function createPlausibleClient(input: {
  host: string;
  auth: AnalyticsKeyAuth;
}) {
  async function run(siteId: string, query: PlausibleQuery) {
    // A self-hosted host is re-screened on every call: its DNS can change
    // after the connection was saved.
    const origin = await normalizePlausibleHost(input.host);
    const dimensions = query.dimensions ?? [];
    const body = await requestAnalyticsApi({
      providerName: PROVIDER_NAME,
      auth: input.auth,
      cloud:
        origin === PLAUSIBLE_CLOUD_HOST ||
        (await isTrustedAnalyticsOrigin(origin)),
      url: `${origin}/api/v2/query`,
      method: "POST",
      body: {
        site_id: siteId,
        metrics: query.metrics,
        date_range: [query.dateRange.startDate, query.dateRange.endDate],
        dimensions,
        filters: query.filters ?? [],
        ...(query.orderBy ? { order_by: query.orderBy } : {}),
        ...(query.pagination
          ? { pagination: query.pagination, include: { total_rows: true } }
          : {}),
      },
    });
    const parsed = queryResponseSchema.safeParse(body);
    if (!parsed.success)
      throw new AnalyticsMalformedResponseError(PROVIDER_NAME);
    return {
      rows: parsed.data.results.map((result) =>
        Object.fromEntries<string | number | null>([
          ...dimensions.map((name, index): [string, string] => [
            name,
            String(result.dimensions[index] ?? ""),
          ]),
          ...query.metrics.map((name, index): [string, number | null] => [
            name,
            result.metrics[index] ?? null,
          ]),
        ]),
      ),
      totalRows: parsed.data.meta?.total_rows,
    };
  }

  return {
    /** Runs one Stats API v2 query for `siteId`, the site's domain in Plausible. */
    async query(
      siteId: string,
      query: Omit<PlausibleQuery, "pagination">,
    ): Promise<PlausibleRow[]> {
      return (await run(siteId, query)).rows;
    },

    /** One page of a query's rows, and how many rows it has in all. */
    async queryPage(
      siteId: string,
      query: PlausibleQuery & { pagination: { limit: number; offset: number } },
    ): Promise<{ rows: PlausibleRow[]; totalRows: number }> {
      const { rows, totalRows } = await run(siteId, query);
      if (totalRows === undefined)
        throw new AnalyticsMalformedResponseError(PROVIDER_NAME);
      return { rows, totalRows };
    },
  };
}
