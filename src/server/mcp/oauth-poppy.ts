import { z } from "zod";
import { getMcpResource } from "@/lib/oauth-resource";
import {
  buildDomainProtectedResourceMetadata,
  buildPoppyDocument,
  getPoppyProtectedResources,
  handlePoppyDiscoveryRequest,
  OAUTH_PROTECTED_RESOURCE_PATH,
  POPPY_WELL_KNOWN_PATH,
} from "@/shared/poppy";

const JWT_BEARER_CLIENT_ASSERTION_TYPE =
  "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";
const MAX_CLIENT_ASSERTION_BODY_BYTES = 64 * 1024;

const jsonObjectSchema = z.record(z.string(), z.unknown());
const cloudflareGlobalSchema = z.looseObject({
  Cloudflare: z
    .looseObject({
      compatibilityFlags: z
        .looseObject({
          global_fetch_strictly_public: z.boolean().optional(),
        })
        .optional(),
    })
    .optional(),
});

// Matches workers-oauth-provider's CIMD guard so runtimes without Cloudflare's
// global_fetch_strictly_public flag (such as standalone password mode) do not
// enable CIMD and fail with 500 on HTTPS client IDs.
export function supportsCimdRuntime(): boolean {
  const parsed = cloudflareGlobalSchema.safeParse(globalThis);
  return (
    parsed.success &&
    parsed.data.Cloudflare?.compatibilityFlags?.global_fetch_strictly_public ===
      true
  );
}

function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  const parts = jwt.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const base64 = parts[1].replaceAll("-", "+").replaceAll("_", "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    const parsed = jsonObjectSchema.safeParse(
      JSON.parse(new TextDecoder().decode(bytes)),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function oauthJsonError(
  request: Request,
  status: number,
  error: string,
  description: string,
): Response {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    Pragma: "no-cache",
  });
  if (request.headers.get("Origin")) {
    headers.set("Access-Control-Allow-Origin", "*");
  }
  return new Response(
    JSON.stringify({
      error,
      error_description: description,
    }),
    { status, headers },
  );
}

async function readBoundedBodyText(
  request: Request,
  maxBytes: number,
): Promise<string | null> {
  const contentLength = request.headers.get("Content-Length");
  if (contentLength) {
    const declaredBytes = Number(contentLength);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      await request.body?.cancel();
      return null;
    }
  }

  // The Workers types leave a body's chunks as `any`; they are bytes.
  const body = request.body as ReadableStream<Uint8Array> | null;
  if (!body) return "";

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}

export function handlePoppyOAuthDiscoveryRequest(
  request: Request,
  hostedBaseUrl: string,
): Response | null {
  if (!supportsCimdRuntime()) return null;

  const requestUrl = new URL(request.url);
  const { pathname } = requestUrl;
  if (
    pathname !== POPPY_WELL_KNOWN_PATH &&
    pathname !== OAUTH_PROTECTED_RESOURCE_PATH
  ) {
    return null;
  }

  const baseUrl = new URL(hostedBaseUrl);
  if (requestUrl.origin !== baseUrl.origin) {
    return Response.redirect(`${baseUrl.origin}${pathname}`, 308);
  }

  if (pathname === POPPY_WELL_KNOWN_PATH) {
    return handlePoppyDiscoveryRequest(
      request,
      buildPoppyDocument({
        domain: baseUrl.host,
        logoUri: new URL(
          "/android-chrome-512x512.png",
          baseUrl.origin,
        ).toString(),
        mcpUrl: getMcpResource(baseUrl.origin),
      }),
    );
  }

  return handlePoppyDiscoveryRequest(
    request,
    buildDomainProtectedResourceMetadata({
      origin: baseUrl.origin,
      issuer: baseUrl.origin,
    }),
  );
}

// Poppy 1.0 §4.1 / RFC 7523bis require client assertion `aud` to be the issuer
// as a single string, rejecting arrays and token-endpoint URLs that the
// underlying provider still accepts for untyped JWTs.
export async function inspectTokenClientAssertion(
  request: Request,
  expectedIssuer: string,
): Promise<{ request: Request } | { response: Response }> {
  if (request.method !== "POST") return { request };

  const contentType = (request.headers.get("Content-Type") ?? "")
    .split(";")[0]
    ?.trim()
    .toLowerCase();
  if (contentType !== "application/x-www-form-urlencoded") return { request };

  const text = await readBoundedBodyText(
    request,
    MAX_CLIENT_ASSERTION_BODY_BYTES,
  );
  if (text === null) {
    return {
      response: oauthJsonError(
        request,
        400,
        "invalid_request",
        "Request body is too large",
      ),
    };
  }

  // Match workers-oauth-provider's CLIENT_AUTHENTICATION_PARAMETERS normalization
  // so empty duplicate fields cannot bypass the audience check.
  const params = new URLSearchParams(text);
  const assertionTypes = params
    .getAll("client_assertion_type")
    .filter((entry) => entry !== "");
  const assertions = params
    .getAll("client_assertion")
    .filter((entry) => entry !== "");
  if (
    assertionTypes.length === 1 &&
    assertionTypes[0] === JWT_BEARER_CLIENT_ASSERTION_TYPE &&
    assertions.length === 1
  ) {
    const payload = decodeJwtPayload(assertions[0]);
    if (payload && payload.aud !== expectedIssuer) {
      return {
        response: oauthJsonError(
          request,
          401,
          "invalid_client",
          "Client assertion aud must equal the issuer",
        ),
      };
    }
  }

  const headers = new Headers(request.headers);
  headers.delete("Content-Length");
  return {
    request: new Request(request.url, {
      method: request.method,
      headers,
      body: text,
    }),
  };
}

export async function withPoppyProtectedResources(
  response: Response,
  hostedBaseUrl: string,
): Promise<Response> {
  if (!supportsCimdRuntime()) return response;

  let rawMetadata: unknown;
  try {
    rawMetadata = await response.clone().json();
  } catch {
    return response;
  }

  const parsed = jsonObjectSchema.safeParse(rawMetadata);
  if (!parsed.success) return response;

  const existing = Array.isArray(parsed.data.protected_resources)
    ? parsed.data.protected_resources.filter(
        (entry): entry is string => typeof entry === "string",
      )
    : [];
  const protectedResources = [
    ...new Set([...existing, ...getPoppyProtectedResources(hostedBaseUrl)]),
  ];

  const headers = new Headers(response.headers);
  headers.delete("Content-Length");
  return new Response(
    JSON.stringify({
      ...parsed.data,
      protected_resources: protectedResources,
    }),
    {
      status: response.status,
      statusText: response.statusText,
      headers,
    },
  );
}
