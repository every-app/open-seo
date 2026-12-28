import { canWorkInProjects } from "@/lib/org-permissions";
import { createMcpHandler } from "agents/mcp/server";
import {
  hostHeaderValidationResponse,
  isLegacyRequest,
  localhostAllowedHostnames,
  localhostAllowedOrigins,
  type McpServer,
  originValidationResponse,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import { getHostedBaseUrl } from "@/lib/auth";
import { MCP_SCOPE } from "@/lib/oauth-resource";
import { resolveCloudflareAccessContext } from "@/middleware/ensure-user/cloudflareAccess";
import { resolveLocalNoAuthContext } from "@/middleware/ensure-user/delegated";
import {
  createWorkersOAuthMcpProps,
  hostedWorkersOAuthMcpPropsSchema,
  isRetiredGrant,
  MCP_AUTH_CONTEXT_PROP,
  MCP_ROUTE,
} from "@/server/mcp/context";
import { getPublicOrigin } from "@/server/mcp/public-origin";
import { createOpenSeoMcpServer } from "@/server/mcp/server";
import { supportsMcpApps } from "@/server/mcp/ui-capabilities";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { describeError } from "@/server/lib/errors";

// Mirrors the agents SDK's DEFAULT_CORS_OPTIONS so legacy responses carry the
// same CORS surface as the modern handler's.
const MCP_CORS_HEADERS = {
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Authorization, mcp-session-id, MCP-Protocol-Version, Mcp-Method, Mcp-Name",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "mcp-session-id",
  "Access-Control-Max-Age": "86400",
} as const;

const SURFMIND_CHROME_EXTENSION_HOSTNAME = "pghallcbnfabbgfijhbcldaapmgidnaa";
const SURFMIND_CHROME_EXTENSION_ORIGIN = `chrome-extension://${SURFMIND_CHROME_EXTENSION_HOSTNAME}`;

function withMcpCors(response: Response) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(MCP_CORS_HEADERS)) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// Port of the host/origin validation the agents SDK handler applies to the
// requests it serves; legacy requests bypass that handler, so it runs here.
function validateLegacyRequest(
  request: Request,
  allowedOriginHostnames?: string[],
) {
  const url = new URL(request.url);
  const isLocal = localhostAllowedHostnames().includes(url.hostname);
  const isWorkersDev = url.hostname.endsWith(".workers.dev");
  const acceptedHostnames = isLocal
    ? localhostAllowedHostnames()
    : isWorkersDev
      ? [url.hostname]
      : undefined;
  const hostRejection = acceptedHostnames
    ? hostHeaderValidationResponse(request, acceptedHostnames)
    : undefined;
  if (hostRejection) return withMcpCors(hostRejection);

  const acceptedOrigins =
    allowedOriginHostnames ??
    (isWorkersDev
      ? [...localhostAllowedOrigins(), url.hostname]
      : localhostAllowedOrigins());
  const originRejection = originValidationResponse(request, acceptedOrigins);
  return originRejection ? withMcpCors(originRejection) : undefined;
}

async function handleLegacyJsonRequest(
  request: Request,
  createServer: () => McpServer,
) {
  if (request.method !== "POST") {
    return withMcpCors(
      Response.json(
        {
          jsonrpc: "2.0",
          error: { code: -32000, message: "Method not allowed." },
          id: null,
        },
        { status: 405, headers: { Allow: "POST, OPTIONS" } },
      ),
    );
  }

  // The SDK's own legacy fallbacks (agents' compat lane, the MCP SDK's
  // legacyStatelessFallback) construct this transport without
  // enableJsonResponse, which answers with an SSE stream and retains the
  // per-request server plus a keepalive for the response lifetime. JSON mode
  // buffers the response and lets the finally below tear everything down
  // before the request completes. JSON mode silently drops server-to-client
  // requests (sampling/elicitation) and would hang the buffered response —
  // no OpenSEO tool issues them.
  const server = createServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    return withMcpCors(await transport.handleRequest(request));
  } finally {
    await Promise.all([
      transport.close().catch(() => {}),
      server.close().catch(() => {}),
    ]);
  }
}

// Hosted applies exact-origin validation before passing the corresponding
// hostname allowlist to the SDK as defense in depth. Self-hosted leaves the
// option unset so the handler's localhost-class default applies — an allowlist
// derived from the request's own Host would accept a DNS-rebinding page
// trivially. Non-browser MCP clients send no Origin and are unaffected either
// way.
export function createRequestHandler(
  createServer: () => McpServer,
  allowedOriginHostnames?: string[],
) {
  const modernHandler = createMcpHandler(createServer, {
    route: MCP_ROUTE,
    allowedOriginHostnames,
    legacy: "reject",
    // MCP serving is strictly stateless: no notification is ever published,
    // so refuse subscriptions/listen outright (in-band -32603 before the
    // ack). The SSE streams it would otherwise hold open pin isolates for
    // hours and turn every isolate death into a burst of exceededMemory
    // request outcomes (EVE-95).
    maxSubscriptions: 0,
  });

  return async (request: Request, env: unknown, ctx: ExecutionContext) => {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: MCP_CORS_HEADERS });
    }
    if (new URL(request.url).pathname !== MCP_ROUTE) {
      return withMcpCors(new Response("Not Found", { status: 404 }));
    }
    if (!(await isLegacyRequest(request))) {
      return modernHandler(request, env, ctx);
    }

    const rejection = validateLegacyRequest(request, allowedOriginHostnames);
    return rejection ?? handleLegacyJsonRequest(request, createServer);
  };
}

export async function handleAuthenticatedOpenSeoMcpRequest(
  request: Request,
  props: unknown,
  env: unknown,
  ctx: ExecutionContext,
): Promise<Response> {
  const result = hostedWorkersOAuthMcpPropsSchema.safeParse(props);
  if (!result.success) {
    return new Response("MCP auth context required", { status: 403 });
  }
  if (!result.data[MCP_AUTH_CONTEXT_PROP].scopes.includes(MCP_SCOPE)) {
    return new Response("MCP scope required", { status: 403 });
  }

  const hostedUrl = new URL(getHostedBaseUrl());
  const origin = request.headers.get("Origin");
  if (
    origin &&
    origin !== hostedUrl.origin &&
    origin !== SURFMIND_CHROME_EXTENSION_ORIGIN
  ) {
    return withMcpCors(new Response("Invalid Origin", { status: 403 }));
  }

  // A hosted credential is bound to the organization that was active when it
  // was created (OAuth: at consent; API key: at creation) and stays bound for
  // its lifetime. The grant can outlive the membership (member removed), so
  // require a live member row in exactly that org on every request: once it
  // is gone the credential is dead, with no fallback to another org. The 401
  // pushes compliant clients back through OAuth, and the new grant binds to
  // whichever org is active at that consent.
  const authContext = result.data[MCP_AUTH_CONTEXT_PROP];
  // A former guest grant can never act as its claimant.
  // The uncaught exception log shows drizzle's "Failed query" message only;
  // the database error that caused it lives on error.cause.
  const membership = isRetiredGrant(props)
    ? null
    : await AuthRepository.getMembership(
        authContext.userId,
        authContext.organizationId,
      ).catch((error: unknown) => {
        console.error(
          `mcp.auth membership lookup failed: ${describeError(error)}`,
        );
        throw error;
      });
  if (!membership || !canWorkInProjects(membership.role)) {
    return new Response("Organization access revoked", {
      status: 401,
      headers: { "WWW-Authenticate": 'Bearer error="invalid_token"' },
    });
  }

  // The handler would fall back to the provider-populated ctx.props on its
  // own; passing authContext explicitly hands it the schema-validated copy
  // (with the per-request role stamped in — roles are never baked into
  // tokens) and keeps this path symmetrical with self-hosted, which has no
  // ctx.props.
  const requestProps = createWorkersOAuthMcpProps({
    ...authContext,
    role: membership.role,
    // The only per-request client signal that reaches a tools/call: initialize's
    // clientInfo is long gone by then and this transport never populates
    // ServerContext.http.req. Display only (report attribution).
    userAgent: request.headers.get("user-agent") ?? undefined,
  });
  const supportsApps = await supportsMcpApps(request);
  return createRequestHandler(
    () => createOpenSeoMcpServer(requestProps, supportsApps),
    [hostedUrl.hostname, SURFMIND_CHROME_EXTENSION_HOSTNAME],
  )(request, env, ctx);
}

export async function handleSelfHostedOpenSeoMcpRequest(
  request: Request,
  authMode: "cloudflare_access" | "local_noauth",
  env: unknown,
  ctx: ExecutionContext,
): Promise<Response> {
  // Preflight does not carry an authenticated application context.
  if (request.method === "OPTIONS") {
    return new Response(null, { headers: MCP_CORS_HEADERS });
  }

  const identity =
    authMode === "local_noauth"
      ? await resolveLocalNoAuthContext()
      : await resolveCloudflareAccessContext(request.headers);
  const props = createWorkersOAuthMcpProps({
    userId: identity.userId,
    userEmail: identity.userEmail,
    organizationId: identity.organizationId,
    baseUrl: getPublicOrigin(request),
    userAgent: request.headers.get("user-agent") ?? undefined,
  });

  const supportsApps = await supportsMcpApps(request);
  return createRequestHandler(() =>
    createOpenSeoMcpServer(props, supportsApps),
  )(request, env, ctx);
}
