import { z } from "zod";
import { normalizeAndValidateStartUrl } from "@/server/lib/audit/url-policy";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { readBoundedText } from "@/server/lib/scrape";
import type { PlausibleProblem } from "@/shared/plausible";

const PLAUSIBLE_CLOUD_URL = "https://plausible.io";
const PLAUSIBLE_TIMEOUT_MS = 20_000;

export class PlausibleApiError extends Error {
  constructor(public readonly problem: PlausibleProblem) {
    super(`Plausible Stats API: ${problem}`);
    this.name = "PlausibleApiError";
  }
}

const queryResponseSchema = z.object({
  results: z.array(
    z.object({
      metrics: z.array(z.number().nullable()),
      dimensions: z.array(z.string()),
    }),
  ),
});

type PlausibleQueryRow = z.infer<typeof queryResponseSchema>["results"][number];

export type PlausibleFilter = [string, string, string[]];

export interface PlausibleQuery {
  metrics: string[];
  dateRange: [string, string];
  dimensions?: string[];
  filters?: PlausibleFilter[];
  orderBy?: [string, "asc" | "desc"][];
  limit?: number;
}

function problemForStatus(status: number): PlausibleProblem {
  if (status === 401) return "invalid_key";
  // Plausible Cloud answers 402 when the team's plan has no Stats API.
  if (status === 402) return "no_stats_api";
  // 400 is a query the instance can't run, e.g. an older Community Edition
  // without channel filters; an unknown site answers 401.
  if (status === 400) return "unsupported_query";
  if (status === 404) return "site_not_found";
  if (status === 429) return "rate_limited";
  return "unreachable";
}

/**
 * The Docker edition sends outbound requests through a crawl gateway that
 * forwards plain GETs without credentials, so it can't reach a self-hosted
 * Stats API.
 */
export async function canReachSelfHosted(): Promise<boolean> {
  return !(await getOptionalEnvValue("CRAWL_GATEWAY_URL"));
}

/**
 * The instance origin to query: Plausible Cloud by default, or a self-hosted
 * Community Edition https address that passes the outbound URL policy.
 */
export async function resolvePlausibleOrigin(
  input: string | undefined,
): Promise<string> {
  if (!input || input === PLAUSIBLE_CLOUD_URL) return PLAUSIBLE_CLOUD_URL;
  if (!(await canReachSelfHosted())) {
    throw new PlausibleApiError("self_hosted_unavailable");
  }
  let url: URL;
  try {
    url = new URL(await normalizeAndValidateStartUrl(input));
  } catch {
    throw new PlausibleApiError("invalid_address");
  }
  // The API key goes in a header, so never over plain http.
  if (url.protocol !== "https:") throw new PlausibleApiError("invalid_address");
  return url.origin;
}

async function requestPlausible(
  origin: string,
  apiKey: string,
  path: string,
  body?: unknown,
): Promise<unknown> {
  let response: Response;
  try {
    // On Workers, global_fetch_strictly_public refuses private addresses;
    // installs with the Docker crawl gateway never get a self-hosted origin.
    response = await fetch(`${origin}${path}`, {
      method: body === undefined ? "GET" : "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(PLAUSIBLE_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new PlausibleApiError("unreachable");
  }
  if (!response.ok) {
    await response.body?.cancel();
    console.warn(`Plausible ${path} answered ${response.status}`);
    throw new PlausibleApiError(problemForStatus(response.status));
  }
  // A self-hosted address can point anywhere, so the body is read bounded.
  const text = await readBoundedText(response).catch(() => null);
  try {
    return text === null ? null : (JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

/** One Stats API v2 query (POST /api/v2/query) against a resolved origin. */
export async function queryPlausible(
  site: { origin: string; siteId: string; apiKey: string },
  query: PlausibleQuery,
): Promise<PlausibleQueryRow[]> {
  const parsed = queryResponseSchema.safeParse(
    await requestPlausible(site.origin, site.apiKey, "/api/v2/query", {
      site_id: site.siteId,
      metrics: query.metrics,
      date_range: query.dateRange,
      dimensions: query.dimensions,
      filters: query.filters,
      order_by: query.orderBy,
      pagination: query.limit ? { limit: query.limit } : undefined,
    }),
  );
  if (!parsed.success) throw new PlausibleApiError("unreachable");
  return parsed.data.results;
}

const sitesResponseSchema = z.object({
  sites: z.array(z.object({ domain: z.string() })),
});

/**
 * The sites a Stats API key can read (GET /api/v1/sites, first 100). Plausible
 * serves this read-only endpoint to Stats API keys on every plan with the
 * Stats API.
 */
export async function listPlausibleSites(
  origin: string,
  apiKey: string,
): Promise<string[]> {
  const parsed = sitesResponseSchema.safeParse(
    await requestPlausible(origin, apiKey, "/api/v1/sites?limit=100"),
  );
  if (!parsed.success) throw new PlausibleApiError("unreachable");
  return parsed.data.sites.map((site) => site.domain);
}
