import { z } from "zod";
import { MAX_HTML_BYTES, readTextUpTo } from "@/server/lib/audit/html-response";
import { AppError } from "@/server/lib/errors";
import { getCloroFetch } from "@/server/lib/provider-access";
import { timeSearch } from "@/server/lib/searchTiming";

const CLORO_API_BASE = "https://api.cloro.dev";
// Default for async task requests and time-limited website research.
const CLORO_REQUEST_TIMEOUT_MS = 60_000;
// Bounded read before JSON.parse so an unexpected payload can't exhaust memory.
const MAX_RESPONSE_BYTES = 4 * MAX_HTML_BYTES;
// Retry idempotent GETs on transient 5xx. Never replay an ambiguous POST.
const CLORO_GET_MAX_RETRIES = 2;
const CLORO_RETRY_BACKOFF_MS = 250;

export const cloroErrorCode = z.enum([
  "INTERNAL_SERVER_ERROR",
  "CONCURRENCY_LIMIT_EXCEEDED",
  "UPSTREAM_ERROR",
  "VALIDATION_ERROR",
]);

const cloroErrorSchema = z.object({
  error: z
    .object({
      code: cloroErrorCode.optional().catch(undefined),
      message: z.string().optional(),
    })
    .optional(),
});

export type CloroResponse = {
  json: unknown;
  /** Credits reported via `X-Credits-Charged` header, or null if absent. */
  creditsCharged: number | null;
};

type CloroRequestOptions = {
  signal?: AbortSignal;
  timeoutMs?: number;
  retryConcurrency?: boolean;
};

function parseCreditsHeader(response: Response): number | null {
  const raw = response.headers.get("x-credits-charged");
  if (raw === null) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function asTimeoutError(error: unknown, path: string): unknown {
  if (
    !(error instanceof Error) ||
    (error.name !== "TimeoutError" && error.name !== "AbortError")
  ) {
    return error;
  }
  console.warn("cloro.upstream-timeout", {
    event: "cloro.upstream-timeout",
    path,
  });
  const timeoutError = new AppError(
    "UPSTREAM_UNAVAILABLE",
    "Search data provider timed out. Try again in a moment.",
    { provider: "cloro", providerPath: path },
  );
  timeoutError.name = "CloroTimeoutError";
  return timeoutError;
}

function classifyHttpError(
  status: number,
  path: string,
  json: unknown,
): AppError {
  const parsed = cloroErrorSchema.safeParse(json);
  const code = parsed.success ? parsed.data.error?.code : undefined;
  const message = parsed.success ? parsed.data.error?.message : undefined;
  const details = {
    provider: "cloro",
    httpStatus: String(status),
    ...(code && { providerCode: code }),
  };

  if (status === 400) {
    console.warn("cloro.validation-error", {
      event: "cloro.validation-error",
      path,
      code,
    });
    return new AppError(
      "VALIDATION_ERROR",
      message || "The search request was rejected.",
      details,
    );
  }
  if (status === 429) {
    console.warn("cloro.rate-limited", {
      event: "cloro.rate-limited",
      path,
      code,
    });
    return new AppError(
      "RATE_LIMITED",
      "Search data provider is busy right now. Try again in a moment.",
      details,
    );
  }
  if (status === 401 || status === 403) {
    console.error("cloro.account-error", {
      event: "cloro.account-error",
      path,
      status,
      code,
    });
    return new AppError(
      "UPSTREAM_UNAVAILABLE",
      "Search data provider is temporarily unavailable. Try again later.",
      details,
    );
  }
  if (status >= 500) {
    console.warn("cloro.upstream-http-failed", {
      event: "cloro.upstream-http-failed",
      path,
      status,
      code,
    });
    return new AppError(
      "UPSTREAM_UNAVAILABLE",
      "Search data provider is temporarily unavailable. Try again later.",
      details,
    );
  }
  console.error("cloro.http-failed", {
    event: "cloro.http-failed",
    path,
    status,
    code,
  });
  return new AppError(
    "INTERNAL_ERROR",
    `Search data provider returned HTTP ${status}.`,
    details,
  );
}

async function requestCloro(
  method: "GET" | "POST",
  url: string,
  operation: string,
  body: unknown,
  options: CloroRequestOptions = {},
): Promise<CloroResponse> {
  const cloroFetch = await getCloroFetch();
  if (!cloroFetch) {
    throw new AppError("INTERNAL_ERROR", "CLORO_API_KEY is not configured");
  }

  const maxRetries = method === "GET" ? CLORO_GET_MAX_RETRIES : 0;
  const signal =
    options.signal ??
    AbortSignal.timeout(options.timeoutMs ?? CLORO_REQUEST_TIMEOUT_MS);

  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await cloroFetch(url, {
        method,
        headers: {
          Accept: "application/json",
          ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
        },
        body: method === "POST" ? JSON.stringify(body) : undefined,
        signal,
      });
    } catch (error) {
      throw asTimeoutError(error, operation);
    }

    if (response.status >= 500 && attempt < maxRetries) {
      await new Promise((resolve) =>
        setTimeout(resolve, CLORO_RETRY_BACKOFF_MS * (attempt + 1)),
      );
      continue;
    }

    let text: string;
    try {
      text = await readTextUpTo(response, MAX_RESPONSE_BYTES);
    } catch (error) {
      throw asTimeoutError(error, operation);
    }

    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }

    if (!response.ok) {
      // A concurrency refusal explicitly did not start a task. Keep the
      // same timeout and hold, and never retry a transport or server error.
      if (
        options.retryConcurrency &&
        response.status === 429 &&
        attempt < 3 &&
        cloroErrorSchema.safeParse(json).data?.error?.code ===
          "CONCURRENCY_LIMIT_EXCEEDED"
      ) {
        await new Promise((resolve) =>
          setTimeout(resolve, 1000 * 2 ** attempt),
        );
        continue;
      }
      throw classifyHttpError(response.status, operation, json);
    }

    return {
      json,
      creditsCharged: parseCreditsHeader(response),
    };
  }
}

export type CloroMonitor = "google" | "chatgpt" | "gemini" | "aimode";

export function cloroPost(
  path: `/v1/monitor/${CloroMonitor}` | "/v1/async/task/batch",
  body: unknown,
  options?: CloroRequestOptions,
): Promise<CloroResponse> {
  return timeSearch("provider", path, () =>
    requestCloro("POST", CLORO_API_BASE + path, path, body, options),
  );
}

export function getCloroTask(
  taskId: string,
  options?: CloroRequestOptions,
): Promise<CloroResponse> {
  // Keep the paid task receipt out of timings, logs and error details.
  const path = "/v1/async/task";
  const url = `${CLORO_API_BASE}${path}/${encodeURIComponent(taskId)}`;
  return timeSearch("provider", path, () =>
    requestCloro("GET", url, path, undefined, options),
  );
}
