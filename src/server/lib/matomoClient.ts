import { z } from "zod";
import {
  AnalyticsApiError,
  AnalyticsMalformedResponseError,
  SelfHostedAddressRejectedError,
} from "@/server/lib/analyticsApiErrors";
import { publicFetch } from "@/server/lib/public-fetch";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { screenSelfHostedOrigin } from "@/server/lib/selfHostedOrigin";

const PROVIDER_NAME = "Matomo";
// Matomo answers within seconds once its reports are archived.
const TIMEOUT_MS = 30_000;
// Matomo Cloud instances live on their own subdomain of matomo.cloud.
const MATOMO_CLOUD_PATTERN = /^https:\/\/[a-z0-9-]+\.matomo\.cloud$/;

const siteSchema = z.object({
  idsite: z.union([z.string(), z.number()]).transform(String),
  name: z.string(),
  main_url: z.string().nullish(),
  timezone: z.string().nullish(),
});
const errorSchema = z.object({
  result: z.literal("error"),
  message: z.string(),
});

export type MatomoSite = z.infer<typeof siteSchema>;
/** One row of a Matomo report: its label, metrics and metadata. */
export type MatomoRow = Record<string, unknown>;

/**
 * Matomo instances the operator trusts (MATOMO_HOST, comma-separated), and
 * Matomo Cloud. These are called with plain fetch, like the other providers'
 * cloud origins: the Docker edition's crawl gateway carries GETs only and
 * strips credentials, so it can't reach an analytics API.
 */
async function trustedBases(): Promise<string[]> {
  const value = (await getOptionalEnvValue("MATOMO_HOST")) ?? "";
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .flatMap((entry) => {
      try {
        const url = new URL(entry.includes("://") ? entry : `https://${entry}`);
        return [`${url.origin}${url.pathname}`.replace(/\/+$/, "")];
      } catch {
        return [];
      }
    });
}

/**
 * Where a Matomo instance's API is: its origin plus the path Matomo is
 * installed under, with no trailing slash. A trusted instance is used as is;
 * any other is screened like any self-hosted analytics address.
 */
export async function normalizeMatomoHost(
  input: string,
): Promise<{ base: string; trusted: boolean }> {
  const trimmed = input.trim().replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
  } catch {
    throw new SelfHostedAddressRejectedError(PROVIDER_NAME);
  }
  // A pasted dashboard URL ends in index.php; the API lives beside it.
  const path = url.pathname.replace(/\/index\.php$/, "").replace(/\/+$/, "");
  const base = `${url.origin}${path}`;
  if (
    url.protocol === "https:" &&
    (MATOMO_CLOUD_PATTERN.test(url.origin) ||
      (await trustedBases()).includes(base))
  ) {
    return { base, trusted: true };
  }
  const origin = await screenSelfHostedOrigin(url.origin, PROVIDER_NAME);
  return { base: `${origin}${path}`, trusted: false };
}

/**
 * Matomo reports errors as HTTP 200 with `result: "error"`. Its messages for a
 * bad token and for a site the token can't view are stable enough to map.
 */
function errorStatus(message: string): number {
  const text = message.toLowerCase();
  if (text.includes("website id") || text.includes("idsite")) return 404;
  if (
    text.includes("token") ||
    text.includes("logged in") ||
    text.includes("access")
  )
    return 401;
  return 502;
}

/** Matomo's time zone for a site, as an IANA name OpenSEO can use. */
export function matomoTimeZone(value: string | null | undefined) {
  if (!value) return null;
  if (value === "UTC") return "UTC";
  // Matomo also offers fixed offsets such as UTC+2. Etc/GMT signs are inverted.
  const offset = /^UTC([+-])(\d{1,2})$/.exec(value);
  if (offset) {
    const hours = Number(offset[2]);
    if (hours === 0) return "UTC";
    return `Etc/GMT${offset[1] === "+" ? "-" : "+"}${hours}`;
  }
  if (/^UTC[+-]/.test(value)) return null;
  return value;
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AnalyticsMalformedResponseError(PROVIDER_NAME);
  return parsed.data;
}

const rowsSchema = z.array(z.record(z.string(), z.unknown()));

/**
 * A client for one Matomo instance. Every call is a POST with the token in the
 * body, as Matomo asks for tokens restricted to secure requests.
 */
export function createMatomoClient(input: { host: string; tokenAuth: string }) {
  async function call(
    method: string,
    params: Record<string, string> = {},
  ): Promise<unknown> {
    // Re-screened on every call: a self-hosted host's DNS can change after
    // the connection was saved.
    const { base, trusted } = await normalizeMatomoHost(input.host);
    const body = new URLSearchParams({
      module: "API",
      format: "JSON",
      language: "en",
      method,
      ...params,
      token_auth: input.tokenAuth,
    });
    const send = trusted ? fetch : publicFetch;
    const response = await send(`${base}/index.php`, {
      method: "POST",
      redirect: "manual",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new AnalyticsApiError(
        response.status,
        `${PROVIDER_NAME} answered ${response.status}.`,
      );
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new AnalyticsMalformedResponseError(PROVIDER_NAME);
    }
    const error = errorSchema.safeParse(json);
    if (error.success) {
      // The message can echo request details, so it isn't passed on.
      const status = errorStatus(error.data.message);
      throw new AnalyticsApiError(
        status,
        `${PROVIDER_NAME} refused the request (${status}).`,
      );
    }
    return json;
  }

  return {
    /** Sites the token can view. */
    async listSites(): Promise<MatomoSite[]> {
      return parse(
        z.array(siteSchema),
        await call("SitesManager.getSitesWithAtLeastViewAccess"),
      );
    },

    /** One site; fails unless the token can view it. */
    async getSite(idSite: string): Promise<MatomoSite> {
      return parse(
        siteSchema,
        await call("SitesManager.getSiteFromId", { idSite }),
      );
    },

    /** The rows of a report over one period (such as a range). */
    async report(
      method: string,
      params: Record<string, string>,
    ): Promise<MatomoRow[]> {
      const value = await call(method, params);
      // Single-row reports (Goals.get) come back as one object.
      if (value && typeof value === "object" && !Array.isArray(value))
        return [parse(z.record(z.string(), z.unknown()), value)];
      return parse(rowsSchema, value);
    },

    /** The rows of a report for each period of a multi-period request, by period. */
    async reportByPeriod(
      method: string,
      params: Record<string, string>,
    ): Promise<Record<string, MatomoRow[]>> {
      return parse(
        z.record(z.string(), rowsSchema),
        await call(method, params),
      );
    },

    /** A raw API value, for lists whose shape varies (goals, segments). */
    async raw(method: string, params: Record<string, string>) {
      return call(method, params);
    },
  };
}

export type MatomoClient = ReturnType<typeof createMatomoClient>;
