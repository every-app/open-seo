import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import type { ErrorCode } from "@/shared/error-codes";

export function createAgentRouterDataforseoFetch(
  key: string,
  baseUrl = "https://api.agentrouter.to",
  idempotencyKey?: string,
): typeof fetch {
  const origin = new URL(baseUrl);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  if (
    (origin.protocol !== "https:" && !(local && origin.protocol === "http:")) ||
    origin.pathname !== "/" ||
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash
  ) {
    throw new AppError(
      "AUTH_CONFIG_MISSING",
      "AGENTROUTER_BASE_URL must be an HTTPS origin or a loopback HTTP origin.",
    );
  }
  return async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (
      url.origin !== "https://api.dataforseo.com" ||
      !url.pathname.startsWith("/v3/")
    )
      throw new AppError(
        "AGENTROUTER_UNSUPPORTED",
        "AgentRouter supports production DataForSEO v3 requests.",
      );
    const headers = new Headers({ Authorization: `Bearer ${key}` });
    for (const name of ["Accept", "Accept-Encoding", "Content-Type"]) {
      const value = request.headers.get(name);
      if (value !== null) headers.set(name, value);
    }
    if (request.method === "POST" && idempotencyKey)
      headers.set("Idempotency-Key", idempotencyKey);
    const response = await fetch(
      origin.origin + "/providers/dataforseo" + url.pathname + url.search,
      {
        method: request.method,
        headers,
        body: request.body ? await request.text() : undefined,
        redirect: "error",
        signal: request.signal,
      },
    );
    const code = response.headers.get("X-AgentRouter-Error");
    if (code) {
      const errorCode: ErrorCode =
        response.status === 402
          ? "AGENTROUTER_BILLING_ISSUE"
          : [401, 403].includes(response.status)
            ? "AGENTROUTER_AUTH_FAILED"
            : response.status === 429
              ? "RATE_LIMITED"
              : ["UNSUPPORTED_OPERATION", "INPUT_INVALID"].includes(code)
                ? "AGENTROUTER_UNSUPPORTED"
                : "UPSTREAM_UNAVAILABLE";
      const error = z
        .object({ status_message: z.string() })
        .safeParse(await response.json().catch(() => null));
      const runId = response.headers.get("X-AgentRouter-Run-Id");
      const details = {
        provider: "agentrouter",
        code,
        path: url.pathname,
        ...(runId && { runId }),
      };
      console.warn("agentrouter.refused", details);
      throw new AppError(
        errorCode,
        `AgentRouter: ${error.success ? error.data.status_message : code}`,
        details,
      );
    }
    return response;
  };
}
