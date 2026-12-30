import { publicFetch } from "@/server/lib/public-fetch";
import {
  AnalyticsApiError,
  AnalyticsMalformedResponseError,
} from "@/server/lib/analyticsApiErrors";

// Analytics APIs answer within seconds; past this the instance is stuck.
const TIMEOUT_MS = 30_000;

/**
 * How an API-key provider's requests authenticate: the project's key sent as
 * a bearer token or API key header, or an Every App gateway's fetch, which puts the gateway's
 * key on each call.
 */
export type AnalyticsKeyAuth =
  | { apiKey: string; header?: "Api-Key" }
  | { gatewayFetch: typeof fetch };

function retryAfterSeconds(response: Response): number | null {
  const value = Number(response.headers.get("retry-after"));
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * One request to an API-key analytics provider, returning its JSON. This
 * decides where a key may go: with a project key, plain fetch reaches only
 * the provider's fixed cloud origin, and any other URL goes through
 * publicFetch, so its origin must already have been screened with
 * screenSelfHostedOrigin. Through the gateway no key is set here. Redirects
 * are never followed.
 */
export async function requestAnalyticsApi(input: {
  providerName: string;
  auth: AnalyticsKeyAuth;
  /** The URL is on the provider's fixed cloud origin. */
  cloud: boolean;
  url: string;
  method?: "GET" | "POST";
  body?: unknown;
}): Promise<unknown> {
  const headers = new Headers({ Accept: "application/json" });
  if (input.body !== undefined) headers.set("Content-Type", "application/json");
  let send: (url: string, init: RequestInit) => Promise<Response>;
  if ("apiKey" in input.auth) {
    if (input.auth.header) headers.set(input.auth.header, input.auth.apiKey);
    else headers.set("Authorization", `Bearer ${input.auth.apiKey}`);
    send = input.cloud ? fetch : publicFetch;
  } else {
    send = input.auth.gatewayFetch;
  }
  const response = await send(input.url, {
    method: input.method ?? "GET",
    redirect: "manual",
    headers,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }),
  });
  if (!response.ok) {
    // Drain the body so the connection is released; error text can echo the
    // query, so it isn't passed on.
    await response.body?.cancel();
    throw new AnalyticsApiError(
      response.status,
      `${input.providerName} answered ${response.status}.`,
      retryAfterSeconds(response),
    );
  }
  try {
    const body: unknown = await response.json();
    return body;
  } catch {
    throw new AnalyticsMalformedResponseError(input.providerName);
  }
}
