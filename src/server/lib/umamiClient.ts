import { z } from "zod";
import { publicFetch } from "@/server/lib/public-fetch";
import {
  AnalyticsApiError,
  AnalyticsMalformedResponseError,
} from "@/server/lib/analyticsApiErrors";
import { screenSelfHostedOrigin } from "@/server/lib/selfHostedOrigin";
import { UMAMI_CLOUD_HOST } from "@/shared/analytics";

const PROVIDER_NAME = "Umami";

const UMAMI_TIMEOUT_MS = 30_000;
const WEBSITES_PAGE_SIZE = 100;
const MAX_WEBSITE_PAGES = 10;

const websiteSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  domain: z.string().nullable(),
});
const websitesPageSchema = z.object({
  data: z.array(websiteSchema),
  count: z.number().int(),
});
// Umami returns some sums as strings.
const metricValue = z.union([z.number(), z.string()]);
const metricRowSchema = z.object({
  name: z.string(),
  pageviews: metricValue,
  visitors: metricValue,
  visits: metricValue,
  bounces: metricValue,
  totaltime: metricValue,
});
const seriesSchema = z.array(z.object({ x: z.string(), y: z.number() }));
const pageviewSeriesSchema = z.object({
  pageviews: seriesSchema,
  sessions: seriesSchema,
});

export type UmamiWebsite = z.infer<typeof websiteSchema>;
export type UmamiMetricRow = z.infer<typeof metricRowSchema>;

/** Umami Cloud serves its API under /v1, a self-hosted instance under /api. */
function apiBase(origin: string): string {
  return origin === UMAMI_CLOUD_HOST ? `${origin}/v1` : `${origin}/api`;
}

/**
 * The origin requests go to: Umami Cloud as is, or a screened self-hosted
 * origin (see screenSelfHostedOrigin).
 */
export async function normalizeUmamiHost(input: string): Promise<string> {
  const trimmed = input.trim().replace(/\/+$/, "");
  if (trimmed === UMAMI_CLOUD_HOST) return trimmed;
  return screenSelfHostedOrigin(trimmed, PROVIDER_NAME);
}

function retryAfterSeconds(response: Response): number | null {
  const value = Number(response.headers.get("retry-after"));
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * How requests authenticate: an API key sent as a bearer token, or an Every
 * App gateway's fetch, which puts the gateway's key on each call and reaches
 * Umami Cloud or the one self-hosted host the gateway names.
 */
export type UmamiAuth = { apiKey: string } | { gatewayFetch: typeof fetch };

/** A date range as Umami takes it: epoch milliseconds and the zone to bucket days in. */
export type UmamiRange = { startAt: number; endAt: number; timeZone: string };

function rangeParams(range: UmamiRange) {
  return {
    startAt: String(range.startAt),
    endAt: String(range.endAt),
    timezone: range.timeZone,
  };
}

export function createUmamiClient(input: { host: string; auth: UmamiAuth }) {
  async function get(path: string, params: Record<string, string> = {}) {
    // A self-hosted host is re-screened on every call: its DNS can change
    // after the connection was saved.
    const origin = await normalizeUmamiHost(input.host);
    const headers = new Headers({ Accept: "application/json" });
    let send: (url: string, init: RequestInit) => Promise<Response>;
    if ("apiKey" in input.auth) {
      headers.set("Authorization", `Bearer ${input.auth.apiKey}`);
      send = origin === UMAMI_CLOUD_HOST ? fetch : publicFetch;
    } else {
      send = input.auth.gatewayFetch;
    }
    const query = new URLSearchParams(params).toString();
    const response = await send(
      `${apiBase(origin)}${path}${query ? `?${query}` : ""}`,
      {
        redirect: "manual",
        headers,
        signal: AbortSignal.timeout(UMAMI_TIMEOUT_MS),
      },
    );
    if (!response.ok) {
      await response.body?.cancel();
      throw new AnalyticsApiError(
        response.status,
        `Umami answered ${response.status}.`,
        retryAfterSeconds(response),
      );
    }
    try {
      const body: unknown = await response.json();
      return body;
    } catch {
      throw new AnalyticsMalformedResponseError(PROVIDER_NAME);
    }
  }

  function parse<T>(schema: z.ZodType<T>, value: unknown): T {
    const parsed = schema.safeParse(value);
    if (!parsed.success)
      throw new AnalyticsMalformedResponseError(PROVIDER_NAME);
    return parsed.data;
  }

  return {
    /** Websites the key can view, its teams' included. */
    async listWebsites(): Promise<UmamiWebsite[]> {
      const websites: UmamiWebsite[] = [];
      for (let page = 1; page <= MAX_WEBSITE_PAGES; page++) {
        const body = parse(
          websitesPageSchema,
          await get("/websites", {
            includeTeams: "true",
            page: String(page),
            pageSize: String(WEBSITES_PAGE_SIZE),
          }),
        );
        websites.push(...body.data);
        if (websites.length >= body.count || body.data.length === 0) break;
      }
      return websites;
    },

    async getWebsite(websiteId: string): Promise<UmamiWebsite> {
      return parse(
        websiteSchema,
        await get(`/websites/${encodeURIComponent(websiteId)}`),
      );
    },

    /**
     * Visits, visitors, pageviews, bounces and time on site grouped by `type`
     * (channel, entry, referrer, utmCampaign, event), largest first. `filters`
     * are Umami's own, such as `referrer: "re.<regex>"`.
     */
    async metrics(
      websiteId: string,
      options: {
        type: string;
        range: UmamiRange;
        limit: number;
        filters?: Record<string, string>;
      },
    ): Promise<UmamiMetricRow[]> {
      return parse(
        z.array(metricRowSchema),
        await get(
          `/websites/${encodeURIComponent(websiteId)}/metrics/expanded`,
          {
            type: options.type,
            ...rangeParams(options.range),
            limit: String(options.limit),
            ...options.filters,
          },
        ),
      );
    },

    /** Pageviews and sessions per day. */
    async dailyPageviews(
      websiteId: string,
      options: { range: UmamiRange; filters?: Record<string, string> },
    ) {
      return parse(
        pageviewSeriesSchema,
        await get(`/websites/${encodeURIComponent(websiteId)}/pageviews`, {
          unit: "day",
          ...rangeParams(options.range),
          ...options.filters,
        }),
      );
    },
  };
}
