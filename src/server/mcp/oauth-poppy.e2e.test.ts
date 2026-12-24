import { createHash, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createKvFake } from "./oauth-kv-test-support";
import { createOpenSeoOAuthProvider } from "./oauth-provider";

const BASE = "https://app.openseo.so";
const MCP_RESOURCE = `${BASE}/mcp`;
const POPPY_CLIENT_ID = "https://agent.example/agent.json";
const POPPY_JWKS_URI = "https://agent.example/jwks.json";
const POPPY_REDIRECT_URI = "https://agent.example/oauth/callback";
const JWT_BEARER_ASSERTION_TYPE =
  "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";

vi.mock("cloudflare:workers", () => ({
  waitUntil: (promise: Promise<unknown>) => void promise,
  // oxlint-disable-next-line typescript/no-extraneous-class
  WorkerEntrypoint: class {},
  env: {},
}));
vi.mock("@/lib/auth", () => ({
  getHostedBaseUrl: () => "https://app.openseo.so",
}));
vi.mock("@/middleware/ensure-user/hosted", () => ({
  resolveHostedContext: async () => ({
    userId: "user-1",
    userEmail: "user@example.com",
    organizationId: "org-1",
    role: "member",
  }),
}));
vi.mock("@/server/features/activation/mcpActivation", () => ({
  recordMcpAuthorized: async () => {},
  completeOnboardingFromAgent: async () => {},
  markMcpConnected: async () => {},
}));
vi.mock("@/server/lib/posthog", () => ({ captureServerEvent: async () => {} }));
vi.mock("@/server/mcp/transport", () => ({
  handleAuthenticatedOpenSeoMcpRequest: async (
    _request: Request,
    props: unknown,
  ) => Response.json({ props }),
}));

const ctx: ExecutionContext = {
  waitUntil() {},
  passThroughOnException() {},
  props: {},
};

const tokenResponseSchema = z.looseObject({
  access_token: z.string(),
  refresh_token: z.string(),
  token_type: z.string(),
});
const tokenErrorSchema = z.looseObject({ error: z.string() });
const propsEchoSchema = z.object({
  props: z.object({
    openSeoAuth: z.looseObject({
      userId: z.string(),
      organizationId: z.string(),
      clientId: z.string(),
      scopes: z.array(z.string()),
    }),
  }),
});

function encodeBase64UrlJson(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

type Provider = ReturnType<typeof createOpenSeoOAuthProvider>;
type Env = Parameters<Provider["fetch"]>[1];

let provider: Provider;
let env: Env;

beforeEach(() => {
  provider = createOpenSeoOAuthProvider(() => new Response("app"));
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the provider touches only OAUTH_KV
  env = { OAUTH_KV: createKvFake() } as unknown as Env;
});

afterEach(() => vi.unstubAllGlobals());

const dispatch = (request: Request) => provider.fetch(request, env, ctx);

function tokenFormRequest(body: string | URLSearchParams) {
  return dispatch(
    new Request(`${BASE}/api/auth/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: typeof body === "string" ? body : body.toString(),
    }),
  );
}

function assertionTokenRequest(
  assertion: string,
  params: Record<string, string>,
) {
  return tokenFormRequest(
    new URLSearchParams({
      client_id: POPPY_CLIENT_ID,
      client_assertion_type: JWT_BEARER_ASSERTION_TYPE,
      client_assertion: assertion,
      ...params,
    }),
  );
}

async function createPoppyTestAgent() {
  const keyPair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const publicJwk = {
    ...(await crypto.subtle.exportKey("jwk", keyPair.publicKey)),
    kid: "poppy-key-1",
    use: "sig",
    alg: "ES256",
  };

  vi.stubGlobal("Cloudflare", {
    compatibilityFlags: { global_fetch_strictly_public: true },
  });
  vi.stubGlobal("fetch", (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === POPPY_CLIENT_ID) {
      return Promise.resolve(
        Response.json({
          client_id: POPPY_CLIENT_ID,
          client_name: "Test Personal Agent",
          jwks_uri: POPPY_JWKS_URI,
          redirect_uris: [POPPY_REDIRECT_URI],
          token_endpoint_auth_method: "private_key_jwt",
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
        }),
      );
    }
    if (url === POPPY_JWKS_URI) {
      return Promise.resolve(Response.json({ keys: [publicJwk] }));
    }
    return Promise.reject(new Error(`Unexpected fetch: ${url}`));
  });

  async function signClientAssertion(
    overrides: { aud?: string | string[]; jti?: string } = {},
  ) {
    const now = Math.floor(Date.now() / 1000);
    const signingInput = [
      encodeBase64UrlJson({ alg: "ES256", typ: "JWT", kid: publicJwk.kid }),
      encodeBase64UrlJson({
        iss: POPPY_CLIENT_ID,
        sub: POPPY_CLIENT_ID,
        aud: overrides.aud ?? BASE,
        iat: now,
        exp: now + 60,
        jti: overrides.jti ?? randomBytes(16).toString("base64url"),
      }),
    ].join(".");
    const signature = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      keyPair.privateKey,
      new TextEncoder().encode(signingInput),
    );
    return `${signingInput}.${Buffer.from(signature).toString("base64url")}`;
  }

  return { signClientAssertion };
}

async function expectOAuthError(
  response: Response,
  status: number,
  error: string,
) {
  expect(response.status).toBe(status);
  expect(tokenErrorSchema.parse(await response.json()).error).toBe(error);
}

async function expectMcpClient(
  accessToken: string,
  extraHeaders?: Record<string, string>,
) {
  const res = await dispatch(
    new Request(MCP_RESOURCE, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, ...extraHeaders },
    }),
  );
  expect(res.status).toBe(200);
  return propsEchoSchema.parse(await res.json()).props.openSeoAuth;
}

describe("Poppy 1.0 discovery and CIMD private_key_jwt flow (real workers-oauth-provider)", () => {
  it("discovers MCP via poppy.json, signs in without resource, accesses /mcp, refreshes, and revokes", async () => {
    const { signClientAssertion } = await createPoppyTestAgent();

    const [poppyRes, domainPrmRes, mcpPrmRes, asMetaRes] = await Promise.all([
      dispatch(new Request(`${BASE}/.well-known/poppy.json`)),
      dispatch(new Request(`${BASE}/.well-known/oauth-protected-resource`)),
      dispatch(new Request(`${BASE}/.well-known/oauth-protected-resource/mcp`)),
      dispatch(new Request(`${BASE}/.well-known/oauth-authorization-server`)),
    ]);
    expect(poppyRes.status).toBe(200);
    expect(await poppyRes.json()).toMatchObject({
      protocol_version: "1.0",
      organization: { name: "OpenSEO", domain: "app.openseo.so" },
      apis: [{ type: "mcp", url: MCP_RESOURCE }],
    });
    expect(await domainPrmRes.json()).toMatchObject({
      resource: BASE,
      authorization_servers: [BASE],
    });
    expect(await mcpPrmRes.json()).toMatchObject({
      resource: MCP_RESOURCE,
      authorization_servers: [BASE],
    });
    const asMeta = z
      .looseObject({
        issuer: z.string(),
        protected_resources: z.array(z.string()),
        token_endpoint_auth_methods_supported: z.array(z.string()),
        client_id_metadata_document_supported: z.boolean(),
      })
      .parse(await asMetaRes.json());
    expect(asMeta.issuer).toBe(BASE);
    expect(asMeta.client_id_metadata_document_supported).toBe(true);
    expect(asMeta.token_endpoint_auth_methods_supported).toContain(
      "private_key_jwt",
    );
    expect(asMeta.protected_resources).toEqual(
      expect.arrayContaining(["https://openseo.so", BASE, MCP_RESOURCE]),
    );

    // Poppy §4.5: sign-in omits `resource`; later token requests name the MCP server URL.
    const codeVerifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256")
      .update(codeVerifier)
      .digest("base64url");
    const query = new URLSearchParams({
      response_type: "code",
      client_id: POPPY_CLIENT_ID,
      redirect_uri: POPPY_REDIRECT_URI,
      scope: "mcp offline_access",
      state: "poppy-state-1",
      code_challenge: challenge,
      code_challenge_method: "S256",
    });

    const authorizeRes = await dispatch(
      new Request(`${BASE}/api/auth/oauth2/authorize?${query.toString()}`),
    );
    expect(authorizeRes.status).toBe(302);
    expect(authorizeRes.headers.get("Location")).toContain("/oauth-consent");

    const consentRes = await dispatch(
      new Request(`${BASE}/api/oauth/consent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: BASE },
        body: JSON.stringify({ accept: true, query: query.toString() }),
      }),
    );
    expect(consentRes.status).toBe(200);
    const { redirectTo } = z
      .object({ redirectTo: z.string() })
      .parse(await consentRes.json());
    const redirectUrl = new URL(redirectTo);
    expect(redirectUrl.searchParams.get("iss")).toBe(BASE);
    const code = redirectUrl.searchParams.get("code");
    if (!code) throw new Error("authorization code missing from redirect");

    const exchangeRes = await assertionTokenRequest(
      await signClientAssertion(),
      {
        grant_type: "authorization_code",
        code,
        redirect_uri: POPPY_REDIRECT_URI,
        code_verifier: codeVerifier,
        resource: MCP_RESOURCE,
      },
    );
    expect(exchangeRes.status).toBe(200);
    const tokens = tokenResponseSchema.parse(await exchangeRes.json());

    expect(
      await expectMcpClient(tokens.access_token, {
        "Poppy-Session": "eyJ0eXAiOiJwb3BweS1zZXNzaW9uK2p3dCJ9.e30.sig",
        "Poppy-Version": "1.0",
      }),
    ).toMatchObject({
      userId: "user-1",
      organizationId: "org-1",
      clientId: POPPY_CLIENT_ID,
    });

    const refreshRes = await assertionTokenRequest(
      await signClientAssertion(),
      {
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
        resource: MCP_RESOURCE,
      },
    );
    expect(refreshRes.status).toBe(200);
    const refreshed = tokenResponseSchema.parse(await refreshRes.json());
    expect((await expectMcpClient(refreshed.access_token)).clientId).toBe(
      POPPY_CLIENT_ID,
    );

    const revokeRes = await assertionTokenRequest(await signClientAssertion(), {
      token: refreshed.refresh_token,
      token_type_hint: "refresh_token",
    });
    expect(revokeRes.status).toBe(200);

    const afterRevokeRes = await assertionTokenRequest(
      await signClientAssertion(),
      {
        grant_type: "refresh_token",
        refresh_token: refreshed.refresh_token,
        resource: MCP_RESOURCE,
      },
    );
    await expectOAuthError(afterRevokeRes, 400, "invalid_grant");
  });

  it("enforces single-string issuer aud, parameter normalization, size bounds, and jti replay protection", async () => {
    const { signClientAssertion } = await createPoppyTestAgent();
    const missingRefresh = {
      grant_type: "refresh_token",
      refresh_token: "rt_missing",
    };

    const arrayAudRes = await assertionTokenRequest(
      await signClientAssertion({ aud: [BASE, `${BASE}/other`] }),
      missingRefresh,
    );
    expect(arrayAudRes.headers.get("cache-control")).toBe("no-store");
    await expectOAuthError(arrayAudRes, 401, "invalid_client");

    await expectOAuthError(
      await assertionTokenRequest(
        await signClientAssertion({ aud: `${BASE}/api/auth/oauth2/token` }),
        missingRefresh,
      ),
      401,
      "invalid_client",
    );

    const validAssertion = await signClientAssertion();
    await expectOAuthError(
      await assertionTokenRequest(validAssertion, missingRefresh),
      400,
      "invalid_grant",
    );
    await expectOAuthError(
      await assertionTokenRequest(validAssertion, missingRefresh),
      401,
      "invalid_client",
    );

    // Empty duplicate assertion fields and oversized forms must not bypass aud validation.
    const badAudAssertion = await signClientAssertion({
      aud: [BASE, `${BASE}/other`],
    });
    const emptyDupBody = new URLSearchParams([
      ["grant_type", "refresh_token"],
      ["refresh_token", "rt_missing"],
      ["client_id", POPPY_CLIENT_ID],
      ["client_assertion_type", ""],
      ["client_assertion_type", JWT_BEARER_ASSERTION_TYPE],
      ["client_assertion", ""],
      ["client_assertion", badAudAssertion],
    ]);
    await expectOAuthError(
      await tokenFormRequest(emptyDupBody),
      401,
      "invalid_client",
    );

    await expectOAuthError(
      await tokenFormRequest(
        `grant_type=refresh_token&padding=${"a".repeat(70 * 1024)}`,
      ),
      400,
      "invalid_request",
    );
  });

  it("maps unresolvable CIMD metadata at authorize and consent to 400 without redirecting, and redirects alias discovery", async () => {
    await createPoppyTestAgent();

    const missingQuery = new URLSearchParams({
      response_type: "code",
      client_id: "https://missing.example/agent.json",
      redirect_uri: "https://missing.example/callback",
      scope: "mcp",
      state: "s1",
      code_challenge: "challenge",
      code_challenge_method: "S256",
    }).toString();

    const authorizeRes = await dispatch(
      new Request(`${BASE}/api/auth/oauth2/authorize?${missingQuery}`),
    );
    expect(authorizeRes.headers.get("Location")).toBeNull();
    await expectOAuthError(authorizeRes, 400, "invalid_client");

    const consentRes = await dispatch(
      new Request(`${BASE}/api/oauth/consent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: BASE },
        body: JSON.stringify({ accept: true, query: missingQuery }),
      }),
    );
    expect(consentRes.status).toBe(400);

    const aliasRes = await dispatch(
      new Request("https://www.app.openseo.so/.well-known/poppy.json"),
    );
    expect(aliasRes.status).toBe(308);
    expect(aliasRes.headers.get("Location")).toBe(
      `${BASE}/.well-known/poppy.json`,
    );
  });

  it("keeps CIMD and Poppy off when global_fetch_strictly_public is absent", async () => {
    const poppyRes = await dispatch(
      new Request(`${BASE}/.well-known/poppy.json`),
    );
    expect(await poppyRes.text()).toBe("app");

    const authorizeRes = await dispatch(
      new Request(
        `${BASE}/api/auth/oauth2/authorize?response_type=code&client_id=https://missing.example/agent.json&redirect_uri=https://missing.example/callback`,
      ),
    );
    expect(authorizeRes.status).toBe(400);
  });
});
