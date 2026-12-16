import { MCP_OAUTH_SCOPES, MCP_SCOPE } from "../lib/oauth-resource";

export const POPPY_WELL_KNOWN_PATH = "/.well-known/poppy.json";
export const OAUTH_PROTECTED_RESOURCE_PATH =
  "/.well-known/oauth-protected-resource";
export const OAUTH_AUTHORIZATION_SERVER_PATH =
  "/.well-known/oauth-authorization-server";

const POPPY_PROTOCOL_VERSION = "1.0";
const HOSTED_APP_ORIGIN = "https://app.openseo.so";
const HOSTED_MARKETING_ORIGIN = "https://openseo.so";
const POPPY_CACHE_CONTROL = "public, max-age=3600";

const POPPY_SCOPE_DESCRIPTIONS = {
  [MCP_SCOPE]:
    "Read your OpenSEO projects, keywords, and audits, run SEO research tools, and save results",
  offline_access:
    "Stay signed in so the agent can keep working without asking you to sign in again",
} as const;

const POPPY_SCOPE_HINTS = {
  [MCP_SCOPE]: {
    changes: "irreversible",
    personal_data: true,
  },
  offline_access: {
    changes: "none",
    personal_data: false,
  },
} as const;

export function buildPoppyDocument(input: {
  domain: string;
  logoUri: string;
  mcpUrl: string;
}) {
  return {
    protocol_version: POPPY_PROTOCOL_VERSION,
    organization: {
      name: "OpenSEO",
      domain: input.domain,
      logo_uri: input.logoUri,
    },
    auth: {
      scopes: POPPY_SCOPE_DESCRIPTIONS,
      scope_hints: POPPY_SCOPE_HINTS,
    },
    apis: [
      {
        type: "mcp",
        url: input.mcpUrl,
        description:
          "OpenSEO MCP server for keyword research, SERP and competitor analysis, backlinks, site audits, Google Search Console, GA4, and AI visibility",
      },
    ],
  };
}

export function buildDomainProtectedResourceMetadata(input: {
  origin: string;
  issuer: string;
}) {
  return {
    resource: input.origin,
    authorization_servers: [input.issuer],
    scopes_supported: [...MCP_OAUTH_SCOPES],
  };
}

export function getPoppyProtectedResources(hostedBaseUrl: string): string[] {
  const origin = new URL(hostedBaseUrl).origin;
  if (origin === HOSTED_APP_ORIGIN) {
    return [HOSTED_MARKETING_ORIGIN, origin];
  }
  return [origin];
}

export function handlePoppyDiscoveryRequest(
  request: Request,
  body: unknown,
): Response {
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Accept, Content-Type",
  };

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, {
      status: 405,
      headers: { ...corsHeaders, Allow: "GET, HEAD, OPTIONS" },
    });
  }

  const headers = {
    ...corsHeaders,
    "Content-Type": "application/json",
    "Cache-Control": POPPY_CACHE_CONTROL,
  };

  if (request.method === "HEAD") {
    return new Response(null, { status: 200, headers });
  }

  return new Response(JSON.stringify(body), { status: 200, headers });
}
