import { timeSearch } from "@/server/lib/searchTiming";
import { withReportedCharge } from "@/server/billing/searchCharges";
import { gatewayRefusal } from "@every-app/sdk/server";
import { AppError } from "@/server/lib/errors";
import type { ErrorCode } from "@/shared/error-codes";
import { DATAFORSEO_NOT_SET_UP_MESSAGE } from "@/shared/gateway-setup-messages";
import {
  getDataforseoFetch,
  getDataforseoBaseUrl,
} from "@/server/lib/provider-access";
import { applyTregLiveCost } from "@/server/lib/dataforseo/treg";
import {
  ProviderLimit,
  ProviderLimitError,
  withProviderBackoff,
} from "@/server/lib/provider-retry";
// No runtime cycle: envelope.ts imports only the DataforseoErrorClassifier
// type from here.
import {
  dataforseoOperation,
  dataforseoChargeUsd,
  isRecord,
  warnIfUpstreamResponseFailed,
  type DataforseoResponseLike,
  type DataforseoTaskLike,
} from "@/server/lib/dataforseo/envelope";

const API_BASE = "https://api.dataforseo.com";
const MAX_DATAFORSEO_ERROR_PAYLOAD_LENGTH = 1600;
// Safety ceiling on any live call (Lighthouse is the slowest, ~tens of seconds).
const DATAFORSEO_REQUEST_TIMEOUT_MS = 60_000;
// Leave 10 seconds for Google Ads to respond after a retry.
const GOOGLE_ADS_RETRY_WINDOW_MS = DATAFORSEO_REQUEST_TIMEOUT_MS - 10_000;
// Retry idempotent reads on transient 5xx. Total attempts = retries + 1; the
// shared request-timeout signal still caps overall wall time.
const DATAFORSEO_MAX_RETRIES = 2;
const DATAFORSEO_RETRY_BACKOFF_MS = 250;

/**
 * Translates a DataForSEO HTTP/task failure into a product-specific AppError
 * (e.g. "billing issue"). Returns null when the failure isn't one this
 * classifier recognises, so the caller can fall back to a generic error. See
 * {@link createDataforseoBillingClassifier}.
 */
export type DataforseoErrorClassifier = (
  status: number | undefined,
  details: string,
  path: string,
) => AppError | null;

function formatDataforseoErrorPayload(value: unknown): string {
  const text =
    typeof value === "string"
      ? value
      : (() => {
          try {
            return JSON.stringify(value);
          } catch {
            return String(value);
          }
        })();

  return text.length > MAX_DATAFORSEO_ERROR_PAYLOAD_LENGTH
    ? `${text.slice(0, MAX_DATAFORSEO_ERROR_PAYLOAD_LENGTH)}... [truncated]`
    : text;
}

function httpErrorBody(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    // HTTP errors can also be plain text or a proxy error page.
    return null;
  }
}

// DataForSEO reports limits at either level, often on HTTP 200. A mixed
// batch, an accepted task or any reported cost rules out replay.
function checkLimit(body: unknown, path: string, headers: Headers) {
  if (!isRecord(body)) return;
  const tasks = body.tasks;
  if (tasks != null && (!Array.isArray(tasks) || tasks.length > 1)) return;
  const task: unknown = tasks?.[0];
  if (path.endsWith("/task_post") && isRecord(task) && task.id) return;
  const taskStatus = isRecord(task) ? task.status_code : undefined;
  if (taskStatus === 20000 || taskStatus === 20100) return;
  const status = body.status_code === 20000 ? taskStatus : body.status_code;
  if (status !== 40202 && status !== 40209) return;
  if (dataforseoChargeUsd(body) > 0) return;
  throw new ProviderLimitError(
    status === 40202 ? ProviderLimit.PerMinute : ProviderLimit.Concurrency,
    headers,
    {
      provider: "dataforseo",
      providerPath: dataforseoOperation(path),
      providerStatus: String(status),
    },
  );
}

function formatDataforseoRequestPath(url: RequestInfo): string {
  const rawUrl = typeof url === "string" ? url : url.url;
  try {
    return new URL(rawUrl).pathname;
  } catch {
    return rawUrl;
  }
}

/**
 * A refusal the Every App gateway made itself (the app doesn't ask for
 * DataForSEO, the gateway has no key, the call names no organization), as
 * opposed to DataForSEO's own answer
 * passed through, as OpenSEO's error; null for DataForSEO's answer.
 *
 * A missing key gets OpenSEO's own sentence as the message: rank checks store
 * error.message and the MCP tools answer with it, and the gateway's wording
 * is its operator's. The gateway's text stays in the details.
 */
async function gatewayRefusalError(response: Response) {
  const refusal = await gatewayRefusal(response);
  if (!refusal) return null;
  const details = {
    provider: "dataforseo",
    gatewayError: refusal.code,
    gatewayMessage: refusal.message,
  };
  if (refusal.code === "integration_not_configured") {
    return new AppError(
      "DATAFORSEO_AUTH_FAILED",
      DATAFORSEO_NOT_SET_UP_MESSAGE,
      details,
    );
  }
  return new AppError("AUTH_CONFIG_MISSING", refusal.message, details);
}

/**
 * A DataForSEO response body as text, inflated first if it is still gzip.
 * The first two bytes decide, not Content-Encoding: runtimes that already
 * decoded the body keep that header, so trusting it would inflate twice.
 */
export async function readDataforseoText(response: Response): Promise<string> {
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
    return new TextDecoder().decode(bytes);
  }
  const inflated = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Response(inflated).text();
}

/** A request-deadline abort as UPSTREAM_UNAVAILABLE; any other error as is. */
function asDataforseoTimeoutError(error: unknown, url: RequestInfo): unknown {
  if (
    !(error instanceof Error) ||
    (error.name !== "TimeoutError" && error.name !== "AbortError")
  )
    return error;
  const path = formatDataforseoRequestPath(url);
  // Non-reportable, so the error handlers won't log it: warn to keep timeouts
  // visible in Workers Observability.
  console.warn("dataforseo.upstream-timeout", {
    event: "dataforseo.upstream-timeout",
    path: dataforseoOperation(path),
  });
  const timeoutError = new AppError(
    "UPSTREAM_UNAVAILABLE",
    `DataForSEO request timed out on ${path}`,
    { provider: "dataforseo", providerPath: path },
  );
  timeoutError.name = "DataForSEOTimeoutError";
  return timeoutError;
}

/**
 * The single authenticated `fetch` used by every DataForSEO call. Throws on
 * non-2xx; task-level failures (which return HTTP 200) are handled downstream
 * by {@link assertOk}. An optional classifier maps recognised HTTP failures to
 * product errors.
 */
function createAuthenticatedFetch({
  classify,
  retryLimits,
  maxServerErrorRetries = DATAFORSEO_MAX_RETRIES,
}: DataforseoRequestOptions) {
  let serverRetries = 0;
  return async (url: RequestInfo, init?: RequestInit): Promise<Response> => {
    const providerFetch = await getDataforseoFetch();
    // Resolve the signal once so retries share the overall request timeout
    // rather than restarting a fresh 60s budget on each attempt.
    const signal =
      init?.signal ?? AbortSignal.timeout(DATAFORSEO_REQUEST_TIMEOUT_MS);
    // Ask for gzip explicitly: the Docker edition's runtime sends no
    // Accept-Encoding, so DataForSEO answers uncompressed (~9.9 MB vs ~0.6 MB
    // for the US location list) and slow links hit the timeout. That runtime
    // then leaves the body gzipped, so read it with readDataforseoText.
    const headers = new Headers(init?.headers);
    if (!headers.has("Accept-Encoding")) headers.set("Accept-Encoding", "gzip");

    for (;;) {
      let response: Response;
      try {
        response = await providerFetch(url, { ...init, headers, signal });
      } catch (error) {
        // Both abort flavours mean "we ran out of time", and neither carries a
        // useful name of its own: the shared budget above rejects with
        // TimeoutError, while Lighthouse passes its own AbortController
        // deadline via init.signal and rejects with AbortError. Classify them
        // so callers get a provider-degradation error instead of an anonymous
        // internal one. Deliberately not retried: a call that ran past the
        // deadline may already be billed by DataForSEO, and because this is not
        // a DataforseoChargedTaskError the customer is metered nothing for it,
        // so replaying would be spend we eat twice.
        throw asDataforseoTimeoutError(error, url);
      }
      if (response.ok) return response;

      // A gateway refusal: retrying can't fix it.
      const refused = await gatewayRefusalError(response);
      if (refused) throw refused;

      const path = formatDataforseoRequestPath(url);
      // A task_post may already have billed the batch before a 5xx.
      // Keep retries for reads even when they use HTTP POST.
      if (
        response.status >= 500 &&
        serverRetries < maxServerErrorRetries &&
        !/\/task_post\/?$/.test(path)
      ) {
        serverRetries++;
        await new Promise((resolve) =>
          setTimeout(resolve, DATAFORSEO_RETRY_BACKOFF_MS * serverRetries),
        );
        continue;
      }

      const rawText = await readDataforseoText(response);
      const body = httpErrorBody(rawText);
      if (retryLimits && response.status === 429)
        checkLimit(body, path, response.headers);
      const costUsd = dataforseoChargeUsd(body);
      const classified = classify?.(response.status, rawText, path);
      if (classified) throw withReportedCharge(classified, costUsd);

      // An unverified account (status_code 40104) answers with 403, not 401.
      const code: ErrorCode =
        response.status >= 500
          ? "UPSTREAM_UNAVAILABLE"
          : response.status === 429
            ? "RATE_LIMITED"
            : response.status === 401 || response.status === 403
              ? "DATAFORSEO_AUTH_FAILED"
              : "INTERNAL_ERROR";
      const error = new AppError(
        code,
        `DataForSEO HTTP ${response.status} on ${path}`,
        {
          provider: "dataforseo",
          providerStatus: String(response.status),
          providerPath: path,
          ...(costUsd > 0 && { chargedUsd: String(costUsd) }),
          responseBody: formatDataforseoErrorPayload(rawText),
        },
      );
      error.name = "DataForSEOHttpError";
      // UPSTREAM_UNAVAILABLE is non-reportable, and the error handlers only log
      // what they capture, so warn here to keep the provider's failure rate
      // visible in Workers Observability. Warn, not error: there is nothing in
      // the app to fix.
      if (code === "UPSTREAM_UNAVAILABLE")
        console.warn("dataforseo.upstream-http-failed", {
          event: "dataforseo.upstream-http-failed",
          path: dataforseoOperation(path),
          status: response.status,
        });
      throw error;
    }
  };
}

type DataforseoRequestOptions = {
  /** Maps a recognised access / billing HTTP failure to a product error. */
  classify?: DataforseoErrorClassifier;
  /**
   * Set 0 for non-idempotent live calls such as Lighthouse. The transport
   * always disables 5xx retries for task_post. Reads retry transient 5xx by default.
   */
  maxServerErrorRetries?: number;
  /** Only individual searches opt in. AI runs supply their own remaining budget. */
  retryLimits?: true | (() => boolean);
  /** The sandbox host validates requests like production at zero cost. */
  baseUrl?: string;
  signal?: AbortSignal;
};

async function requestDataforseo<TTask extends DataforseoTaskLike>(
  method: "GET" | "POST",
  path: string,
  body: unknown,
  options: DataforseoRequestOptions,
): Promise<DataforseoResponseLike<TTask> | null> {
  // Measure through the body read, including backoff on retryable reads.
  const operation = dataforseoOperation(path);
  return timeSearch("provider", operation, async () => {
    const doFetch = createAuthenticatedFetch(options);
    const url = `${options.baseUrl ?? (await getDataforseoBaseUrl()) ?? API_BASE}${path}`;
    const signal =
      options.signal ?? AbortSignal.timeout(DATAFORSEO_REQUEST_TIMEOUT_MS);
    const init = {
      method,
      headers: {
        Accept: "application/json",
        ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
      },
      body: method === "POST" ? JSON.stringify(body) : undefined,
      signal,
    };
    async function send() {
      const response = await doFetch(url, init);
      // The deadline also covers the body: a slow response can send its headers
      // in time and still run out the clock while the body streams in.
      let text: string;
      try {
        text = await readDataforseoText(response);
      } catch (error) {
        throw asDataforseoTimeoutError(error, url);
      }
      if (text === "") return null;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the task type is the caller's claim about the payload; billing metadata and item fields are validated downstream (envelope.ts + section Zod schemas)
      const parsed = JSON.parse(text) as DataforseoResponseLike<TTask>;
      applyTregLiveCost(response, parsed);
      if (options.retryLimits) checkLimit(parsed, path, response.headers);
      warnIfUpstreamResponseFailed(parsed, operation);
      return parsed;
    }
    if (!options.retryLimits) return send();
    return withProviderBackoff(signal, send, {
      takeRetry: options.retryLimits === true ? undefined : options.retryLimits,
      // Google Ads Live has been observed to reset its quota on the clock minute.
      minuteRetryDeadline:
        operation.startsWith("/v3/keywords_data/google_ads/") &&
        operation.endsWith("/live")
          ? Date.now() + GOOGLE_ADS_RETRY_WINDOW_MS
          : undefined,
    });
  });
}

/**
 * POST `tasks` (the standard array-of-task-payloads body) to a DataForSEO
 * endpoint and return the parsed response envelope. The task type parameter is
 * the caller's claim about the payload shape — fields we act on are validated
 * downstream (billing metadata in envelope.ts, items via the section fetchers'
 * Zod schemas). Auth is read per-call from the Worker env.
 */
export function dataforseoPost<
  TTask extends DataforseoTaskLike = DataforseoTaskLike,
>(
  path: string,
  tasks: unknown[],
  options: DataforseoRequestOptions = {},
): Promise<DataforseoResponseLike<TTask> | null> {
  return requestDataforseo("POST", path, tasks, options);
}

/**
 * POST like {@link dataforseoPost} but return the UN-CONSUMED Response
 * (headers only) — the same auth, retry policy, and HTTP-error ladder apply.
 * For the one endpoint whose body is too big to read eagerly: Lighthouse
 * gates its multi-MB body reads behind a parse lock in the audit worker, and
 * passes its own `signal` so the timeout can be cleared once headers arrive.
 */
export async function dataforseoPostResponse(
  path: string,
  tasks: unknown[],
  options: DataforseoRequestOptions & { signal?: AbortSignal } = {},
): Promise<Response> {
  const doFetch = createAuthenticatedFetch(options);
  const baseUrl = options.baseUrl ?? (await getDataforseoBaseUrl()) ?? API_BASE;
  // Lighthouse returns an unread body to the memory-limited parser.
  return timeSearch("provider", "lighthouse.headers", () =>
    doFetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(tasks),
      signal: options.signal,
    }),
  );
}

/** GET a DataForSEO endpoint (task_get collection, appendix/locations data). */
export function dataforseoGet<
  TTask extends DataforseoTaskLike = DataforseoTaskLike,
>(
  path: string,
  options: DataforseoRequestOptions = {},
): Promise<DataforseoResponseLike<TTask> | null> {
  return requestDataforseo("GET", path, undefined, options);
}
