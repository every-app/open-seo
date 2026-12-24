import {
  ChargedProviderError,
  type ProviderResponse,
} from "@/server/billing/providerResponse";
import { mozRowsUsd } from "@/shared/dataProviders";
import { z } from "zod";
import { readBodyCapped } from "@/server/lib/audit/html-response";
import { AppError, asAppError } from "@/server/lib/errors";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import type { ErrorCode } from "@/shared/error-codes";

// Moz Data API v3: one JSON-RPC 2.0 endpoint, token in a header.
// https://moz.com/api/docs
const MOZ_ENDPOINT = "https://api.moz.com/jsonrpc";
const MOZ_REQUEST_TIMEOUT_MS = 30_000;
// Cloudflare in front of api.moz.com rejects requests without a User-Agent.
const MOZ_USER_AGENT = "OpenSEO (+https://openseo.so)";
// A 50-row list page is about 200 KB: a body ten times that is not an answer
// we read, so stop before buffering it.
const MAX_MOZ_RESPONSE_BYTES = 2 * 1024 * 1024;

// JSON-RPC error codes Moz documents (moz.com/api/docs/guides/error-handling).
const MOZ_AUTH_FAILED = -32651;
const MOZ_INVALID_PARAMS = -32652;
const MOZ_NOT_COMPLETED = -32653;
const MOZ_NOT_FOUND = -32655;
const MOZ_RATE_LIMITED = -32658;
const MOZ_INSUFFICIENT_QUOTA = -32670;
// Documented as the edge block (HTTP 429). Moz also answers a page token it
// no longer recognises with this code on HTTP 500 "Internal error"
// (verified: a day-old or made-up token fails, a fresh one works).
const MOZ_EDGE_OR_INTERNAL = -32650;
// Malformed request on our side: method/id/envelope problems.
const MOZ_REQUEST_ERRORS = new Set([-32600, -32601, -32654, -32700]);

export type MozMetered<T> = ProviderResponse<T>;

/** Whether a list request asked for a page after the first. */
function hasCursor(data: Record<string, unknown>): boolean {
  const offset = data.offset;
  return (
    typeof offset === "object" &&
    offset !== null &&
    "token" in offset &&
    Boolean(offset.token)
  );
}

export type MozSiteQuery = {
  query: string;
  scope: "domain" | "subdomain" | "url";
};

const rpcErrorSchema = z.object({
  error: z.object({
    code: z.number(),
    message: z.string().optional(),
  }),
});

const rpcResultSchema = z.object({ result: z.unknown() });

/** Count only rows Moz returned, even if one of their fields is malformed. */
export function mozListRows(field: string, limit: number) {
  return z
    .object({ [field]: z.array(z.unknown()).max(limit) })
    .transform((result) => result[field].length);
}

export async function mozCall<T>(
  method: string,
  data: Record<string, unknown>,
  resultSchema: z.ZodType<T>,
  billedRows: z.ZodType<number>,
): Promise<MozMetered<T>> {
  const token = await getOptionalEnvValue("MOZ_API_TOKEN");
  if (!token) {
    throw new AppError(
      "MOZ_AUTH_FAILED",
      "MOZ_API_TOKEN is not set on this deployment",
    );
  }

  let response: Response;
  let rawText: string | null;
  try {
    response = await fetch(MOZ_ENDPOINT, {
      method: "POST",
      // Workers rejects "error". Never forward the Moz token to a redirect.
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "user-agent": MOZ_USER_AGENT,
        "x-moz-token": token,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: crypto.randomUUID(),
        method,
        params: { data },
      }),
      signal: AbortSignal.timeout(MOZ_REQUEST_TIMEOUT_MS),
    });
    rawText = await readBodyCapped(response, MAX_MOZ_RESPONSE_BYTES);
  } catch (error) {
    const details = { provider: "moz", providerPath: method };
    if (asAppError(error)?.code === "SUBREQUEST_LIMIT") {
      throw new AppError("SUBREQUEST_LIMIT", "Request limit reached.", details);
    }
    const timedOut =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    throw new AppError(
      "UPSTREAM_UNAVAILABLE",
      timedOut ? "Moz request timed out." : "Moz request failed.",
      details,
    );
  }

  if (rawText === null) {
    throw new AppError(
      "UPSTREAM_UNAVAILABLE",
      `Moz response on ${method} was larger than 2 MB`,
      {
        provider: "moz",
        providerPath: method,
        providerStatus: String(response.status),
      },
    );
  }
  let payload: unknown = null;
  try {
    payload = JSON.parse(rawText);
  } catch {
    // Not JSON: handled as an HTTP failure below.
  }

  const rpcError = rpcErrorSchema.safeParse(payload);
  if (rpcError.success) {
    throw mozRpcError(method, rpcError.data.error, response.status, {
      hasCursor: hasCursor(data),
    });
  }
  if (!response.ok) {
    // A gateway failure without a JSON-RPC envelope (Cloudflare 5xx/403).
    const code: ErrorCode =
      response.status === 429
        ? "RATE_LIMITED"
        : response.status >= 500
          ? "UPSTREAM_UNAVAILABLE"
          : "INTERNAL_ERROR";
    throw new AppError(code, `Moz HTTP ${response.status} on ${method}`, {
      provider: "moz",
      providerStatus: String(response.status),
      providerPath: method,
    });
  }

  const envelope = rpcResultSchema.safeParse(payload);
  const result = envelope.success ? envelope.data.result : undefined;
  // An RPC failure consumes no rows. After success, validate the charge
  // independently so rejecting a malformed item never drops a known cost.
  const rows = billedRows.safeParse(result);
  const parsed = resultSchema.safeParse(result);
  const message = "The link data provider returned an invalid response.";
  if (!rows.success) {
    throw new AppError("INTERNAL_ERROR", message);
  }
  const billing = { path: ["moz", method], costUsd: mozRowsUsd(rows.data) };
  if (!parsed.success) {
    throw new ChargedProviderError("INTERNAL_ERROR", message, billing);
  }
  return { data: parsed.data, billing };
}

function mozRpcError(
  method: string,
  error: { code: number; message?: string },
  status: number,
  request: { hasCursor: boolean },
): AppError {
  const message = error.message ?? `Moz ${method} failed`;
  const details = {
    provider: "moz",
    providerPath: method,
    providerCode: String(error.code),
    providerStatus: String(status),
  };
  if (error.code === MOZ_EDGE_OR_INTERNAL) {
    // The edge block: Moz says to back off, not retry, so it is a rate limit.
    if (status === 429) {
      return new AppError(
        "RATE_LIMITED",
        "Moz is throttling requests from this server. Try again in a few minutes.",
        details,
      );
    }
    if (request.hasCursor) {
      return new AppError(
        "MOZ_CURSOR_EXPIRED",
        "This page cursor has expired. Call again without a cursor to start from the first page.",
        details,
      );
    }
  }
  switch (error.code) {
    case MOZ_AUTH_FAILED:
      return new AppError("MOZ_AUTH_FAILED", message, details);
    case MOZ_INSUFFICIENT_QUOTA:
      // The deployment's monthly row quota is gone: fail closed, loudly.
      return new AppError("MOZ_QUOTA_EXHAUSTED", message, details);
    case MOZ_INVALID_PARAMS:
    case MOZ_NOT_COMPLETED:
      // -32653: valid, but Moz could not carry it out; its message says why.
      return new AppError("VALIDATION_ERROR", message, details);
    case MOZ_RATE_LIMITED:
      return new AppError("RATE_LIMITED", message, details);
    case MOZ_NOT_FOUND:
      return new AppError("NOT_FOUND", message, details);
    default:
      break;
  }
  if (MOZ_REQUEST_ERRORS.has(error.code)) {
    return new AppError("INTERNAL_ERROR", message, details);
  }
  // -32650 (HTTP 500)/-32603/-32602: Moz's own failure. UPSTREAM_UNAVAILABLE is not
  // captured, so warn to keep the provider's failure rate visible in Workers
  // Observability (the label is repeated as `event`, see the DataForSEO core).
  // Moz's own message text stays out of the log: code and status say enough.
  console.warn("moz.upstream-failed", {
    event: "moz.upstream-failed",
    method,
    code: error.code,
    status,
  });
  return new AppError("UPSTREAM_UNAVAILABLE", message, details);
}
