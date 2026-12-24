import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type * as ConnectionsModule from "@/server/mcp/connections";
import type * as HandlerModule from "./handler";
import { SECRET, sign, stripeCaller } from "./handler-test-support";

// Real in-memory SQLite built from the shipped migration: refresh rotation,
// per-user resource scoping and the Settings disconnect are all enforced by
// the queries (conditional update, scoped deletes), which a mocked builder
// chain can't verify. Codes and login links live in Better Auth's verification
// store, stood in for by a map.

const mocks = vi.hoisted(() => ({
  env: {} as Record<string, string | undefined>,
  findUserByEmail: vi.fn(),
  createUser: vi.fn(),
  createApiKey: vi.fn(),
  getMembership: vi.fn(),
  verifications: new Map<string, { value: string; expiresAt: Date }>(),
}));

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async (name: string) => mocks.env[name],
}));
vi.mock("@/server/lib/posthog", () => ({ captureServerError: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  getHostedBaseUrl: () => "https://app.openseo.so",
  getAuth: () => ({
    $context: Promise.resolve({
      internalAdapter: {
        findUserByEmail: mocks.findUserByEmail,
        createUser: mocks.createUser,
        createVerificationValue: async (row: {
          identifier: string;
          value: string;
          expiresAt: Date;
        }) => mocks.verifications.set(row.identifier, row),
        findVerificationValue: async (identifier: string) =>
          mocks.verifications.get(identifier) ?? null,
        consumeVerificationValue: async (identifier: string) => {
          const row = mocks.verifications.get(identifier) ?? null;
          mocks.verifications.delete(identifier);
          return row;
        },
      },
    }),
    api: { createApiKey: mocks.createApiKey, createOrganization: vi.fn() },
  }),
}));
vi.mock("@/server/auth/default-hosted-organization", () => ({
  resolveActiveHostedOrganization: async () => ({
    organizationId: "org-1",
    role: "owner",
  }),
}));
vi.mock("@/server/mcp/oauth-provider", () => ({
  getCapturedOAuthHelpers: () => ({
    listUserGrants: async () => ({ items: [] }),
  }),
}));
vi.mock("@/server/auth/repositories/GuestAccountRepository", () => ({
  GuestAccountRepository: { listClaimedGuestUserIds: async () => [] },
}));
vi.mock("@/server/auth/repositories/AuthRepository", () => ({
  AuthRepository: {
    getMembership: mocks.getMembership,
    setLastActiveOrganization: vi.fn(),
  },
}));

let client: Client;
let handleStripeProjectsRequest: typeof HandlerModule.handleStripeProjectsRequest;
let McpConnectionsService: typeof ConnectionsModule.McpConnectionsService;

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  const testDb = drizzle(client);
  // testDb only exists at runtime, so the module under test must load after
  // these mocks (the sanctioned doMock + dynamic import pattern).
  vi.doMock("@/db", () => ({ db: testDb }));
  vi.doMock("@/db/d1/client", () => ({ d1Db: testDb }));
  vi.doMock("@/db/pg/client", () => ({ pgDb: null }));

  const migration = readFileSync(
    new URL(
      "../../../drizzle/sqlite/0071_stripe_projects_provider.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await client.executeMultiple(
    `CREATE TABLE user (id TEXT PRIMARY KEY);
     CREATE TABLE organization (id TEXT PRIMARY KEY);
     INSERT INTO user VALUES ('user-1'), ('user-2');
     INSERT INTO organization VALUES ('org-1');
     CREATE TABLE apikey (id TEXT PRIMARY KEY, reference_id TEXT NOT NULL);
     ${migration.replaceAll("--> statement-breakpoint", "")}`,
  );

  ({ handleStripeProjectsRequest } = await import("./handler"));
  ({ McpConnectionsService } = await import("@/server/mcp/connections"));
});

afterAll(() => {
  client.close();
});

const { call, accountRequest, codeFor, exchange, accessToken } = stripeCaller(
  () => handleStripeProjectsRequest,
);

let keyCount = 0;

beforeEach(async () => {
  mocks.env = { STRIPE_PROJECTS_SIGNING_SECRET: SECRET };
  mocks.findUserByEmail.mockResolvedValue(null);
  mocks.createUser.mockResolvedValue({ id: "user-1" });
  mocks.getMembership.mockResolvedValue({ role: "owner" });
  mocks.createApiKey.mockImplementation(
    async ({ body }: { body: { userId: string } }) => {
      keyCount += 1;
      const id = `key-${keyCount}`;
      await client.execute({
        sql: "INSERT INTO apikey (id, reference_id) VALUES (?, ?)",
        args: [id, body.userId],
      });
      return { id, key: `oseo_${keyCount}` };
    },
  );
});

describe("handleStripeProjectsRequest", () => {
  it("is off without a signing secret and rejects unsigned or wrongly signed calls", async () => {
    mocks.env = {};
    expect((await call("provisioning/health")).status).toBe(404);

    mocks.env = { STRIPE_PROJECTS_SIGNING_SECRET: SECRET };
    const unsigned = await call("provisioning/health", { signature: null });
    expect(unsigned.status).toBe(401);
    expect(await unsigned.json()).toMatchObject({
      error: { code: "signature_verification_failed" },
    });
    expect(
      (await exchange({ grant_type: "authorization_code", code: "x" }, false))
        .status,
    ).toBe(401);
    expect(
      (
        await call("provisioning/health", {
          signature: sign("", "whsec_other"),
        })
      ).status,
    ).toBe(401);
    expect((await call("provisioning/health")).status).toBe(200);
  });

  it("accepts Stripe's JWT signature once, and only for the request it was signed for", async () => {
    const { publicKey, privateKey } = await generateKeyPair("EdDSA");
    const fetchKeys = vi.fn(async () =>
      Response.json({
        public_keys: [{ ...(await exportJWK(publicKey)), kid: "key_1" }],
      }),
    );
    vi.stubGlobal("fetch", fetchKeys);
    mocks.env = { STRIPE_PROJECTS_API_KEY: "sk_test" };
    const jwt = (path: string, method = "GET", body = "") =>
      new SignJWT({
        htu: `https://app.openseo.so/api/stripe-projects/${path}`,
        htm: method,
        digest: createHash("sha256").update(body).digest("base64url"),
        version: 1,
        jti: crypto.randomUUID(),
      })
        .setProtectedHeader({ alg: "EdDSA", typ: "JWT", kid: "key_1" })
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey);
    const health = (token: string) =>
      call("provisioning/health", {
        signature: null,
        headers: { "stripe-signature-v2": token },
      });

    const token = await jwt("provisioning/health");
    expect((await health(token)).status).toBe(200);
    expect((await health(token)).status).toBe(401);
    expect((await health(await jwt("provisioning/services"))).status).toBe(401);
    // Bound to the body too; with the right bytes it fails on content.
    const tokenCall = async (signedBody: string) =>
      call("oauth/token", {
        body: "grant_type=none",
        form: true,
        signature: null,
        headers: {
          "stripe-signature-v2": await jwt("oauth/token", "POST", signedBody),
        },
      });
    expect((await tokenCall("grant_type=other")).status).toBe(401);
    expect((await tokenCall("grant_type=none")).status).toBe(400);

    // With both credentials set, a valid legacy signature still gets in.
    mocks.env = {
      STRIPE_PROJECTS_API_KEY: "sk_test",
      STRIPE_PROJECTS_SIGNING_SECRET: SECRET,
    };
    const fallback = await call("provisioning/health", {
      headers: { "stripe-signature-v2": await jwt("provisioning/services") },
    });
    expect(fallback.status).toBe(200);
    vi.unstubAllGlobals();
  });

  it("refuses an email Stripe has not verified without creating an account", async () => {
    for (const kyc of [{ verified_fields: ["name"] }, undefined]) {
      const response = await accountRequest({ kyc });

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        type: "error",
        error: { code: "requires_kyc" },
      });
    }
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("refuses to link an OpenSEO account that never confirmed its email", async () => {
    mocks.findUserByEmail.mockResolvedValue({
      user: { id: "user-1", emailVerified: false },
    });

    const response = await accountRequest();

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: "forbidden" },
    });
  });

  it("redeems a code once", async () => {
    const code = await codeFor();
    // Stripe's "Dev@Example.com" must match a later Google sign-in.
    expect(mocks.createUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: "dev@example.com" }),
    );
    const first = await exchange({ grant_type: "authorization_code", code });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({
      token_type: "bearer",
      account: {
        id: "org-1",
        link_action: "created",
        payment_credentials: "provider",
      },
    });
    const replay = await exchange({ grant_type: "authorization_code", code });
    expect(await replay.json()).toMatchObject({ error: "invalid_grant" });
  });

  it("rotates the refresh token on use", async () => {
    const tokens = await accessToken();

    const refreshed = await exchange({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
    });
    expect(refreshed.status).toBe(200);
    const replay = await exchange({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
    });
    expect(await replay.json()).toMatchObject({ error: "invalid_grant" });
  });

  it("gives every provision its own key, which rotate replaces and remove revokes", async () => {
    const { access_token: bearer } = await accessToken();
    const provision = async (idempotencyKey: string = crypto.randomUUID()) => {
      // Stripe sends the same project_id for every resource in a project.
      const response = await call("provisioning/resources", {
        bearer,
        body: JSON.stringify({ service_id: "api", project_id: "proj_1" }),
        headers: { "idempotency-key": idempotencyKey },
      });
      const json: {
        id: string;
        complete: { access_configuration: { key: string; mcp_url: string } };
      } = await response.json();
      return json;
    };
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- existing nested helper
    const keyIds = async () =>
      new Set(
        (await client.execute("SELECT id FROM apikey")).rows.map(
          (row) => row.id,
        ),
      );

    // A retry of the same request is the same resource, with a working key.
    const attempt = await provision("retry-1");
    const first = await provision("retry-1");
    expect(first.id).toBe(attempt.id);
    expect(first.complete.access_configuration.key).not.toBe(
      attempt.complete.access_configuration.key,
    );
    const second = await provision();
    expect(second.id).not.toBe(first.id);
    expect(first.complete.access_configuration.mcp_url).toBe(
      "https://app.openseo.so/mcp",
    );
    expect(mocks.createApiKey).toHaveBeenLastCalledWith({
      body: {
        userId: "user-1",
        name: "Stripe Projects",
        metadata: { organizationId: "org-1" },
      },
    });
    const secondKey = `key-${keyCount}`;
    expect(await keyIds()).toEqual(new Set([`key-${keyCount - 1}`, secondKey]));

    // A read never repeats the key; Stripe keeps the one it was given.
    const unchanged = await call(`provisioning/resources/${first.id}`, {
      bearer,
    });
    expect(await unchanged.json()).toEqual({
      status: "complete",
      id: first.id,
      complete: {},
    });

    const rotated = await call(
      `provisioning/resources/${first.id}/rotate_credentials`,
      { bearer, body: "{}" },
    );
    expect(rotated.status).toBe(200);
    expect(await keyIds()).toEqual(new Set([secondKey, `key-${keyCount}`]));

    const removed = await call(`provisioning/resources/${first.id}/remove`, {
      bearer,
      body: "",
    });
    expect(await removed.json()).toEqual({ status: "removed", id: first.id });
    expect(await keyIds()).toEqual(new Set([secondKey]));
    const read = await call(`provisioning/resources/${first.id}`, { bearer });
    expect(read.status).toBe(404);
  });

  it("keeps one account's resource out of reach of another account's bearer", async () => {
    const owner = await accessToken();
    const created = await call("provisioning/resources", {
      bearer: owner.access_token,
      body: JSON.stringify({ service_id: "api" }),
    });
    const { id }: { id: string } = await created.json();

    mocks.findUserByEmail.mockResolvedValue({
      user: { id: "user-2", emailVerified: true },
    });
    const other = await accessToken({
      email: "teammate@example.com",
      orchestrator: { type: "stripe", stripe: { account: "acct_2" } },
    });

    for (const path of [
      `provisioning/resources/${id}`,
      `provisioning/resources/${id}/rotate_credentials`,
      `provisioning/resources/${id}/remove`,
    ]) {
      const response = await call(path, {
        bearer: other.access_token,
        body: path.endsWith(id) ? undefined : "{}",
      });
      expect(response.status).toBe(404);
    }
  });

  it.each([null, { role: "viewer" }])(
    "rejects a grant without full access (%j)",
    async (membership) => {
      const { access_token: bearer } = await accessToken();
      mocks.getMembership.mockResolvedValue(membership);

      const response = await call("provisioning/resources", {
        bearer,
        body: JSON.stringify({ service_id: "api" }),
      });

      expect(response.status).toBe(401);
      expect(mocks.createApiKey).not.toHaveBeenCalled();
    },
  );

  it("mints dashboard links only for in-app paths", async () => {
    const { access_token: bearer } = await accessToken();
    const link = (path: string) =>
      call("provisioning/deep_links", {
        bearer,
        body: JSON.stringify({ purpose: "dashboard", path }),
      });

    const ok: { url: string } = await (await link("/billing")).json();
    expect(ok.url).toMatch(
      /^https:\/\/app\.openseo\.so\/stripe-projects\/login\?token=/,
    );
    for (const path of ["//evil.com", "/\\evil.com", "https://evil.com"]) {
      expect(await (await link(path)).json()).toMatchObject({
        error: { code: "invalid_path" },
      });
    }
  });
  it("lists the Stripe link under Connected agents, and disconnecting it cuts Stripe off and revokes its keys", async () => {
    await accessToken(); // Linking the same Stripe account twice is one row.
    const { access_token: bearer } = await accessToken();
    await call("provisioning/resources", {
      bearer,
      body: JSON.stringify({ service_id: "api", project_id: "proj_1" }),
    });
    const deepLink = () =>
      call("provisioning/deep_links", {
        bearer,
        body: JSON.stringify({ purpose: "dashboard" }),
      });
    expect((await deepLink()).status).toBe(200);

    expect(
      await McpConnectionsService.listMcpConnections("user-1"),
    ).toMatchObject([
      { kind: "stripe", organizationId: "org-1", stripeAccountId: "acct_1" },
    ]);

    await McpConnectionsService.revokeMcpConnection("user-1", {
      kind: "stripe",
      organizationId: "org-1",
      stripeAccountId: "acct_1",
    });

    expect(await McpConnectionsService.listMcpConnections("user-1")).toEqual(
      [],
    );
    expect((await deepLink()).status).toBe(401);
    expect((await client.execute("SELECT id FROM apikey")).rows).toEqual([]);
  });
});
