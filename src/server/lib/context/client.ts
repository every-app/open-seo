import { z } from "zod";
import { MAX_HTML_BYTES, readTextUpTo } from "@/server/lib/audit/html-response";

// Every call OpenSEO makes to Context.dev goes through this module: audit
// rendering (audit/rendered-page.ts) and the web research tools
// (web-research.ts).

const CONTEXT_API_URL = "https://api.context.dev/v1";

// JSON escaping can expand page HTML several-fold. Bound the transport before
// JSON.parse; a body cut off at the bound is incomplete JSON and fails to parse.
const MAX_RESPONSE_BYTES = 4 * MAX_HTML_BYTES;

// Context includes key_metadata on every authenticated response, error or not.
const usageSchema = z.object({
  key_metadata: z
    .object({ credits_consumed: z.number().nonnegative().optional() })
    .optional(),
});

export type ContextRequest = {
  path: string;
  method?: "GET" | "POST";
  query?: Record<string, string>;
  body?: Record<string, unknown>;
  timeoutMs: number;
};

export type ContextResponse = {
  status: number;
  ok: boolean;
  /** Undefined when the body was not JSON or was cut off at the byte bound. */
  json: unknown;
  /** What Context billed for this request, or null when it didn't say. */
  credits: number | null;
};

function creditsUsed(response: Response, json: unknown): number | null {
  // The header survives a body cut off at the byte bound.
  const header = Number(response.headers.get("x-credits-used") ?? Number.NaN);
  if (Number.isFinite(header) && header >= 0) return header;
  const usage = usageSchema.safeParse(json);
  return usage.success
    ? (usage.data.key_metadata?.credits_consumed ?? null)
    : null;
}

/**
 * One request to Context. Never retried: Context bills a request whether or
 * not its result turned out usable. Throws only when no response arrived.
 */
export async function callContext(
  contextFetch: typeof fetch,
  request: ContextRequest,
): Promise<ContextResponse> {
  const url = new URL(`${CONTEXT_API_URL}${request.path}`);
  if (request.query) url.search = new URLSearchParams(request.query).toString();
  const response = await contextFetch(url, {
    method: request.method ?? "GET",
    ...(request.body && {
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request.body),
    }),
    signal: AbortSignal.timeout(request.timeoutMs),
  });
  const text = await readTextUpTo(response, MAX_RESPONSE_BYTES);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return {
    status: response.status,
    ok: response.ok,
    json,
    credits: creditsUsed(response, json),
  };
}
