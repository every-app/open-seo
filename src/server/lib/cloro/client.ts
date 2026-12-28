import { z } from "zod";
import { parseRetryAfterMs } from "@/server/lib/audit/crawl-throttle";
import { MAX_HTML_BYTES, readTextUpTo } from "@/server/lib/audit/html-response";
import { withReportedCharge } from "@/server/billing/searchCharges";
import { AppError } from "@/server/lib/errors";
import { getCloroFetch } from "@/server/lib/provider-access";
import {
  ProviderLimit,
  ProviderLimitError,
  waitForProviderRetry,
  withProviderBackoff,
} from "@/server/lib/provider-retry";
import { timeSearch } from "@/server/lib/searchTiming";
import { CLORO_USD_PER_CREDIT } from "./pricing";
import { cloroSlots, finishCloroSlot, waitForCloroSlot } from "./slots";
import { runAfterResponse } from "../background";

const CLORO_API_BASE = "https://api.cloro.dev";
// Default for async task requests and time-limited website research.
const CLORO_REQUEST_TIMEOUT_MS = 60_000;
// Bounded read before JSON.parse so an unexpected payload can't exhaust memory.
const MAX_RESPONSE_BYTES = 4 * MAX_HTML_BYTES;
// Task reads are idempotent. Live searches opt into a single server-error retry.
const CLORO_GET_MAX_RETRIES = 2;
const CLORO_RETRY_BACKOFF_MS = 250;
const TRANSIENT_LIVE_STATUSES = new Set([500, 502, 503, 504, 522, 524]);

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
};

export enum CloroLiveSearch {
  Serp = "serp",
  AiVisibility = "ai-visibility",
}

export type CloroPostOptions = CloroRequestOptions & {
  retryFor?: CloroLiveSearch;
  finishReservedSlot?: (disconnected: boolean) => void;
};

function parseCreditsHeader(response: Response): number | null {
  const raw = response.headers.get("x-credits-charged");
  if (!raw?.trim()) return null;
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
    { provider: "cloro", providerPath: `/cloro${path}` },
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
    providerPath: `/cloro${path}`,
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
  options: CloroRequestOptions & {
    retry?: { search: CloroLiveSearch; status?: number };
    disconnected?: boolean;
  } = {},
): Promise<CloroResponse> {
  const cloroFetch = await getCloroFetch();
  if (!cloroFetch) {
    throw new AppError("INTERNAL_ERROR", "CLORO_API_KEY is not configured");
  }

  const maxRetries = method === "GET" ? CLORO_GET_MAX_RETRIES : 0;
  const live = method === "POST" && operation.startsWith("/v1/monitor/");
  const { retry } = options;
  const signal =
    options.signal ??
    AbortSignal.timeout(options.timeoutMs ?? CLORO_REQUEST_TIMEOUT_MS);

  for (let attempt = 0; ; attempt++) {
    if (signal.aborted) throw asTimeoutError(signal.reason, operation);
    const payload = method === "POST" ? JSON.stringify(body) : undefined;
    let response: Response;
    try {
      response = await cloroFetch(url, {
        method,
        headers: {
          Accept: "application/json",
          ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
        },
        body: payload,
        signal,
      });
    } catch (error) {
      if (live) options.disconnected = true;
      throw asTimeoutError(error, operation);
    }

    if (response.status >= 500 && attempt < maxRetries) {
      await new Promise((resolve) =>
        setTimeout(resolve, CLORO_RETRY_BACKOFF_MS * (attempt + 1)),
      );
      continue;
    }

    const creditsCharged = parseCreditsHeader(response);
    const chargedUsd =
      method === "POST" ? (creditsCharged ?? 0) * CLORO_USD_PER_CREDIT : 0;
    let text: string;
    try {
      text = await readTextUpTo(response, MAX_RESPONSE_BYTES);
    } catch (error) {
      const failure = asTimeoutError(error, operation);
      if (!chargedUsd) throw failure;
      throw withReportedCharge(
        failure instanceof AppError
          ? failure
          : new AppError("INTERNAL_ERROR", "Cloro response interrupted", {
              provider: "cloro",
              providerPath: `/cloro${operation}`,
            }),
        chargedUsd,
      );
    }

    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }

    if (!response.ok) {
      const noReportedCharge =
        creditsCharged === 0 || !response.headers.has("x-credits-charged");
      // A missing header can hide a charge to the Cloro account. Limit that
      // risk to one retry per search, even with intervening 429s.
      if (
        retry &&
        !retry.status &&
        noReportedCharge &&
        TRANSIENT_LIVE_STATUSES.has(response.status) &&
        !signal.aborted
      ) {
        retry.status = response.status;
        const retryAfter = parseRetryAfterMs(
          response.headers.get("retry-after"),
        );
        const delayMs =
          Math.max(1000, retryAfter ?? 0) + Math.floor(Math.random() * 500);
        console.warn("cloro.live-retry", {
          ...retry,
          path: operation,
          missingChargeHeader: creditsCharged === null,
          delayMs,
        });
        await waitForProviderRetry(delayMs, signal);
        continue;
      }
      if (
        live &&
        response.status === 429 &&
        noReportedCharge &&
        cloroErrorSchema.safeParse(json).data?.error?.code ===
          "CONCURRENCY_LIMIT_EXCEEDED"
      ) {
        throw new ProviderLimitError(
          ProviderLimit.Concurrency,
          response.headers,
          {
            provider: "cloro",
            providerPath: `/cloro${operation}`,
            httpStatus: "429",
            providerCode: "CONCURRENCY_LIMIT_EXCEEDED",
          },
        );
      }
      throw withReportedCharge(
        classifyHttpError(response.status, operation, json),
        chargedUsd,
      );
    }

    if (retry?.status)
      console.info("cloro.live-http-recovered", { ...retry, path: operation });
    return { json, creditsCharged };
  }
}

export type CloroMonitor = "google" | "chatgpt" | "gemini" | "aimode";

export function cloroPost(
  path: `/v1/monitor/${CloroMonitor}` | "/v1/async/task/batch",
  body: unknown,
  options: CloroPostOptions = {},
): Promise<CloroResponse> {
  const timeout = AbortSignal.timeout(
    options.timeoutMs ?? CLORO_REQUEST_TIMEOUT_MS,
  );
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;
  const live = path.startsWith("/v1/monitor/");
  const retry =
    live && options.retryFor ? { search: options.retryFor } : undefined;
  const request = { signal, retry, disconnected: false };
  const send = () =>
    withProviderBackoff(
      signal,
      () => requestCloro("POST", CLORO_API_BASE + path, path, body, request),
      { untilDeadline: true },
    );
  return timeSearch("provider", path, async () => {
    if (options.finishReservedSlot) {
      try {
        return await send();
      } finally {
        options.finishReservedSlot(request.disconnected);
      }
    }
    const slots = live ? cloroSlots() : undefined;
    if (!slots) return send();
    const id = crypto.randomUUID();
    try {
      // Waiting and every provider retry share one deadline and one slot.
      await waitForCloroSlot(slots, id, signal);
      if (signal.aborted) throw asTimeoutError(signal.reason, path);
      return await send();
    } finally {
      await runAfterResponse(
        finishCloroSlot(slots, id, 0, request.disconnected),
      );
    }
  });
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
