import { readFileSync } from "node:fs";
import type { ToolContext } from "@/server/mcp/context";

export const ORIGIN = "https://app.test";
export const owner = { userId: "u1", organizationId: "org1", projectId: "p1" };

// The website tools take the owner when they are created, not from here.
export const toolContext: ToolContext = {
  auth: {
    ...owner,
    userEmail: "member@app.test",
    role: "member",
    scopes: [],
    baseUrl: ORIGIN,
    clientId: null,
    clientLabel: "OpenSEO Agent",
    source: "agent",
  },
};

/** A provider's sign-in and MCP server, down to the HTTP the client sends. */
export const provider = {
  // Raised to expire the access token. Each refresh spends its refresh token.
  tokenVersion: 1,
  refreshRefused: false,
  duringRefresh: async () => {},
  calls: [] as { name: string; arguments: Record<string, unknown> }[],
  answer: (_args: Record<string, unknown>): unknown => ({}),
};

function tokens() {
  return Response.json({
    access_token: `access-${provider.tokenVersion}`,
    refresh_token: `refresh-${provider.tokenVersion}`,
    token_type: "bearer",
  });
}

export async function providerFetch(
  input: string | URL | Request,
  init?: RequestInit,
) {
  const request = new Request(input, init);
  const { origin, pathname } = new URL(request.url);
  if (pathname.includes("oauth-protected-resource"))
    return new Response(null, { status: 404 });
  if (pathname.includes("/.well-known/"))
    return Response.json({
      issuer: origin,
      authorization_endpoint: `${origin}/authorize`,
      token_endpoint: `${origin}/token`,
      registration_endpoint: `${origin}/register`,
      response_types_supported: ["code"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    });
  if (pathname === "/register")
    return Response.json({
      ...(await request.json<object>()),
      client_id: "client-1",
    });
  if (pathname === "/token") {
    const form = new URLSearchParams(await request.text());
    if (form.get("grant_type") === "authorization_code")
      return form.get("code") === "good-code"
        ? tokens()
        : Response.json({ error: "invalid_grant" }, { status: 400 });
    if (
      provider.refreshRefused ||
      form.get("refresh_token") !== `refresh-${provider.tokenVersion - 1}`
    )
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    await provider.duringRefresh();
    return tokens();
  }
  if (pathname.includes("revoke")) return new Response(null);
  if (
    request.headers.get("authorization") !==
    `Bearer access-${provider.tokenVersion}`
  )
    return new Response(null, { status: 401 });
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const message = await request.json<{
    id?: number;
    method: string;
    params: { name: string; arguments: Record<string, unknown> };
  }>();
  if (message.id === undefined) return new Response(null, { status: 202 });
  if (message.method === "initialize")
    return Response.json({
      jsonrpc: "2.0",
      id: message.id,
      result: {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "provider", version: "1" },
      },
    });
  provider.calls.push(message.params);
  return Response.json({
    jsonrpc: "2.0",
    id: message.id,
    result: {
      content: [
        {
          type: "text",
          text: JSON.stringify(provider.answer(message.params.arguments)),
        },
      ],
    },
  });
}

export const wordpressSites = {
  sites: [
    { blog_id: 11, blogname: "Mine", site_url: "https://mine.test" },
    { blog_id: 22, blogname: "Other", site_url: "https://other.test" },
  ],
  pagination: { total_pages: 1 },
};

export const wordpressPage = () => ({
  id: 5,
  title: { raw: "About &amp; contact" },
  slug: "about",
  status: "publish",
  link: "https://mine.test/about/",
  modified: "2026-12-01T00:00:00",
  excerpt: { raw: "" },
  content: { raw: "<p>Old intro.</p><p>More.</p>" },
  meta: { advanced_seo_description: "Old description" },
});

/** The website tables, and the least of what they and a chat point to. */
export const websiteTables = () => `
    CREATE TABLE user (id text PRIMARY KEY);
    CREATE TABLE projects (id text PRIMARY KEY);
    INSERT INTO user VALUES ('u1'), ('u2');
    INSERT INTO projects VALUES ('p1');
    CREATE TABLE agent_threads (id text PRIMARY KEY, project_id text, user_id text);
    CREATE TABLE agent_turns (id text PRIMARY KEY, thread_id text);
    INSERT INTO agent_threads VALUES ('thread1', 'p1', 'u1');
    INSERT INTO agent_turns VALUES ('turn1', 'thread1');
    ${readFileSync("drizzle/sqlite/0003_light_sage.sql", "utf8")
      .split("--> statement-breakpoint")
      .filter((sql) => sql.includes("CREATE TABLE `verification`"))
      .join("\n")}
    ${readFileSync("drizzle/sqlite/0093_whole_hardball.sql", "utf8").replaceAll("--> statement-breakpoint", "")}
  `;

export const webflowSiteId = "a".repeat(24);
export const webflowSites = {
  result: {
    sites: [{ id: webflowSiteId, displayName: "Mine", shortName: "mine" }],
  },
};
