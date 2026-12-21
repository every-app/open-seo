import type { ZodType } from "zod";
import type * as Start from "@tanstack/react-start";
import type * as Jose from "jose";
import { SignJWT } from "jose";
import { sort } from "remeda";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureUserMiddleware } from "@/middleware/ensureUser";
import { handleSelfHostedOpenSeoMcpRequest } from "@/server/mcp/transport";
import { getProjects } from "@/serverFunctions/projects";
import {
  getOrganizationContext,
  getTeam,
  setMemberAccess,
} from "@/serverFunctions/organization";
import {
  getWorkspaceMergeStatus,
  mergeLegacyWorkspaces,
} from "@/serverFunctions/workspace";
import { resolveUserContextFromHeaders } from "./resolve";

// Real Access tokens (signed by a local key), SQL, middleware, server
// functions and MCP server: only the platform around them is replaced.
const TEAM_DOMAIN = "https://team.cloudflareaccess.com";
const mocks = vi.hoisted(() => ({
  env: {} as Record<string, string | undefined>,
  headers: new Headers(),
}));
vi.mock("cloudflare:workers", () => ({ env: mocks.env, waitUntil: vi.fn() }));
const fixture = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  const { drizzle } = await import("drizzle-orm/libsql");
  const schema = await import("@/db/schema");
  const { generateKeyPair } = await import("jose");
  const { client } = await createAiVisibilityTestDb();
  return {
    client,
    db: drizzle(client, { schema }),
    keys: await generateKeyPair("RS256"),
  };
});
vi.mock("@/db/d1/client", () => ({ d1Db: fixture.db }));
vi.mock("@/db/pg/client", () => ({ pgDb: null }));
vi.mock("jose", async (importOriginal) => ({
  ...(await importOriginal<typeof Jose>()),
  createRemoteJWKSet: () => async () => fixture.keys.publicKey,
}));
vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () => new Request("https://seo.test", { headers: mocks.headers }),
}));
vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...(await importOriginal<typeof Start>()),
  createServerFn: () => ({
    schema: undefined as ZodType | undefined,
    middleware() {
      return this;
    },
    validator(schema: ZodType) {
      this.schema = schema;
      return this;
    },
    handler(handler: (args: { data: unknown; context: unknown }) => unknown) {
      return async (input?: { data: unknown }) =>
        handler({
          data: this.schema?.parse(input?.data),
          context: await resolveUserContextFromHeaders(mocks.headers),
        });
    },
  }),
}));

afterAll(() => fixture.client.close());

beforeEach(async () => {
  for (const key of Object.keys(mocks.env)) delete mocks.env[key];
  Object.assign(mocks.env, {
    DATABASE_PROVIDER: "d1",
    AUTH_MODE: "cloudflare_access",
    TEAM_DOMAIN,
    POLICY_AUD: "aud",
    ACCESS_OWNER_EMAILS: "boss@example.com, Second@example.com",
  });
  await fixture.client.executeMultiple(`
    DELETE FROM organization;
    DELETE FROM user;
    INSERT INTO organization (id, name, slug, created_at)
      VALUES ('shared-workspace', 'Shared organization', 'shared-workspace', 0);
    INSERT INTO projects (id, organization_id, name)
      VALUES ('acme', 'shared-workspace', 'Acme'), ('beta', 'shared-workspace', 'Beta');
  `);
});

/** The next requests come from this person, as Cloudflare Access sends them. */
async function signIn(name: string) {
  const token = await new SignJWT({ email: `${name}@example.com` })
    .setProtectedHeader({ alg: "RS256" })
    .setSubject(`sub-${name}`)
    .setIssuer(TEAM_DOMAIN)
    .setAudience("aud")
    .setExpirationTime("5m")
    .sign(fixture.keys.privateKey);
  mocks.headers = new Headers({ "cf-access-jwt-assertion": token });
}

const projectIds = async () =>
  sort(
    (await getProjects()).map((project) => project.id),
    (a, b) => a.localeCompare(b),
  );

async function openProject(projectId: string) {
  const middleware: Start.AnyFunctionMiddleware = ensureUserMiddleware;
  const server = middleware.options.server;
  if (typeof server !== "function") throw new Error("Missing middleware");
  await server({
    data: { projectId },
    next: vi.fn(),
    context: {},
    method: "GET",
    serverFnMeta: { id: "project", name: "project", filename: "project.ts" },
    signal: new AbortController().signal,
  });
}

async function callMcpTool(name: string, args: Record<string, unknown> = {}) {
  const headers = new Headers(mocks.headers);
  headers.set("Accept", "application/json, text/event-stream");
  headers.set("Content-Type", "application/json");
  const response = await handleSelfHostedOpenSeoMcpRequest(
    new Request("https://seo.test/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    }),
    "cloudflare_access",
    mocks.env,
    { waitUntil() {}, passThroughOnException() {}, props: {} },
  );
  return response.text();
}

/** The owner picks projects for someone who has signed in before. */
async function pick(name: string, picked: string[] | null) {
  await signIn("boss");
  const { members } = await getTeam();
  const target = members.find(
    ({ user }) => user.email === `${name}@example.com`,
  );
  if (!target) throw new Error(`${name} is not on the team`);
  await setMemberAccess({ data: { memberId: target.id, projectIds: picked } });
}

describe("ACCESS_OWNER_EMAILS", () => {
  it("leaves everyone an owner with no team to manage when unset", async () => {
    mocks.env.ACCESS_OWNER_EMAILS = "";
    await signIn("guest");

    expect(await projectIds()).toEqual(["acme", "beta"]);
    expect(await callMcpTool("list_projects")).toContain("Beta");
    expect(await getOrganizationContext()).toMatchObject({
      role: "owner",
      hasTeam: false,
    });
    await expect(getTeam()).rejects.toMatchObject({ code: "NOT_FOUND" });
    const { rows } = await fixture.client.execute("SELECT id FROM member");
    expect(rows).toEqual([]);
  });

  it("opens every project to a listed owner, whatever the email's case", async () => {
    await signIn("second");

    expect(await projectIds()).toEqual(["acme", "beta"]);
    await openProject("beta");
    expect(await callMcpTool("list_projects")).toContain("Beta");
    expect(await getOrganizationContext()).toMatchObject({ hasTeam: true });
  });

  it("opens nothing to someone new, from their first concurrent requests on", async () => {
    await signIn("guest");

    expect(await Promise.all([projectIds(), projectIds()])).toEqual([[], []]);
    await expect(openProject("acme")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(await callMcpTool("list_projects")).not.toContain("Acme");
  });

  it("opens only the picked project in the app and over MCP", async () => {
    await signIn("guest");
    await projectIds();
    await pick("guest", ["acme"]);
    await signIn("guest");

    expect(await projectIds()).toEqual(["acme"]);
    await openProject("acme");
    await expect(openProject("beta")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const listed = await callMcpTool("list_projects");
    expect(listed).toContain("Acme");
    expect(listed).not.toContain("Beta");
    expect(
      await callMcpTool("get_project_context", { projectId: "acme" }),
    ).not.toContain("NOT_FOUND");
    expect(
      await callMcpTool("get_project_context", { projectId: "beta" }),
    ).toContain("NOT_FOUND");

    await pick("guest", []);
    await signIn("guest");
    expect(await projectIds()).toEqual([]);
  });

  it("keeps organization-wide actions from people who aren't owners", async () => {
    await signIn("guest");
    await projectIds();
    await fixture.client.execute(
      "INSERT INTO organization (id, name, slug, created_at) VALUES ('delegated-x', 'x', 'x', 0)",
    );

    expect(await getWorkspaceMergeStatus()).toEqual({
      legacyWorkspaceCount: 0,
    });
    await expect(mergeLegacyWorkspaces()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(getTeam()).rejects.toMatchObject({ code: "NOT_FOUND" });
    const guest = await fixture.db.query.member.findFirst();
    if (!guest) throw new Error("No member row");
    await signIn("other");
    await projectIds();
    await expect(
      setMemberAccess({ data: { memberId: guest.id, projectIds: null } }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
