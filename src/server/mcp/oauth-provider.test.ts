import {
  AuthorizationError as ProviderAuthorizationError,
  GrantType,
  OAuthError as ProviderOAuthError,
  type OAuthProviderOptions,
  type TokenExchangeCallbackOptions,
} from "@cloudflare/workers-oauth-provider";
import type * as WorkersOAuthProvider from "@cloudflare/workers-oauth-provider";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { resolveHostedContext } from "@/middleware/ensure-user/hosted";
import { createOpenSeoOAuthProvider } from "./oauth-provider";

const mocks = vi.hoisted(() => ({
  options: [] as OAuthProviderOptions<unknown>[],
  requests: [] as Request[],
  purges: [] as unknown[],
}));

vi.mock("cloudflare:workers", () => ({
  waitUntil: (promise: Promise<unknown>) => void promise,
  // oxlint-disable-next-line typescript/no-extraneous-class -- runtime shim for the real provider's exported classes
  WorkerEntrypoint: class {},
  // api-key-auth pulls the db client into this module graph; it reads env at
  // module load.
  env: {},
}));

vi.mock("@cloudflare/workers-oauth-provider", async (importOriginal) => {
  const actual = await importOriginal<typeof WorkersOAuthProvider>();
  return {
    ...actual,
    OAuthProvider: class {
      constructor(options: OAuthProviderOptions<unknown>) {
        mocks.options.push(options);
      }

      fetch(request: Request) {
        mocks.requests.push(request);
        return Promise.resolve(new Response(null, { status: 204 }));
      }

      purgeExpiredData(env: unknown, options?: { batchSize?: number }) {
        mocks.purges.push({ env, options });
        return Promise.resolve({
          grantsChecked: 0,
          grantsPurged: 0,
          tokensChecked: 0,
          tokensPurged: 0,
          done: true,
        });
      }
    },
  };
});

vi.mock("@/lib/auth", () => ({
  getHostedBaseUrl: () => "https://app.openseo.so",
}));

vi.mock("@/middleware/ensure-user/hosted", () => ({
  resolveHostedContext: vi.fn(),
}));

vi.mock("@/server/features/activation/mcpActivation", () => ({
  recordMcpAuthorized: vi.fn(),
  completeOnboardingFromAgent: vi.fn(),
  markMcpConnected: vi.fn(),
}));

vi.mock("@/server/lib/posthog", () => ({
  captureServerEvent: vi.fn(),
}));

vi.mock("@/server/mcp/transport", () => ({
  handleAuthenticatedOpenSeoMcpRequest: vi.fn(),
}));

const executionContext = {
  props: {},
  waitUntil() {},
  passThroughOnException() {},
} as ExecutionContext;

async function dispatch(
  provider: ReturnType<typeof createOpenSeoOAuthProvider>,
  request: Request,
) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- mocked provider does not read its KV-backed environment in these configuration tests
  return provider.fetch(request, {} as never, executionContext);
}

function tokenExchangeOptions(requestedScope: string[]) {
  return {
    grantType: GrantType.REFRESH_TOKEN,
    clientId: "client-1",
    subjectClientId: "client-1",
    userId: "user-1",
    grantId: "grant-1",
    resource: "https://app.openseo.so/mcp",
    env: {},
    scope: ["offline_access", "mcp"],
    requestedScope,
    props: {
      openSeoAuth: {
        userId: "user-1",
        userEmail: "user@example.com",
        organizationId: "org-1",
        baseUrl: "https://app.openseo.so",
        clientId: "client-1",
        scopes: ["offline_access", "mcp"],
      },
    },
  } satisfies TokenExchangeCallbackOptions<unknown>;
}

async function invokeDefaultHandler(
  request: Request,
  env: Record<string, unknown>,
) {
  const defaultHandler = mocks.options[0]?.defaultHandler;
  if (
    !defaultHandler ||
    typeof defaultHandler !== "object" ||
    !("fetch" in defaultHandler) ||
    typeof defaultHandler.fetch !== "function"
  ) {
    throw new Error("Missing default handler");
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Workers' handler type requires incoming-only CF metadata; this test Request never inspects request.cf
  const workerRequest = request as Request<
    unknown,
    IncomingRequestCfProperties
  >;
  const rawResponse: unknown = await defaultHandler.fetch(
    workerRequest,
    env,
    executionContext,
  );
  if (!(rawResponse instanceof Response)) {
    throw new Error("Default handler did not return a response");
  }
  return rawResponse;
}

describe("OpenSEO OAuth provider configuration", () => {
  beforeEach(() => {
    mocks.options.length = 0;
    mocks.requests.length = 0;
    mocks.purges.length = 0;
    vi.mocked(resolveHostedContext).mockRejectedValue(
      new Error("UNAUTHENTICATED"),
    );
  });

  it("binds tokens and protected-resource metadata to the canonical MCP URL", async () => {
    const provider = createOpenSeoOAuthProvider(() => new Response("app"));

    await dispatch(provider, new Request("https://app.openseo.so/health"));

    expect(mocks.options).toHaveLength(1);
    expect(mocks.options[0]?.resourceMetadata).toMatchObject({
      resource: "https://app.openseo.so/mcp",
    });
  });

  it("rejects token exchanges that drop the required MCP scope", async () => {
    const provider = createOpenSeoOAuthProvider(() => new Response("app"));

    await dispatch(provider, new Request("https://app.openseo.so/health"));

    const callback = mocks.options[0]?.tokenExchangeCallback;
    if (!callback) throw new Error("Missing token exchange callback");
    expect(() =>
      callback(tokenExchangeOptions(["offline_access"])),
    ).toThrowError(ProviderOAuthError);
    expect(callback(tokenExchangeOptions(["mcp"]))).toEqual({
      accessTokenProps: {
        openSeoAuth: {
          userId: "user-1",
          userEmail: "user@example.com",
          organizationId: "org-1",
          baseUrl: "https://app.openseo.so",
          clientId: "client-1",
          scopes: ["mcp"],
        },
      },
    });
  });

  it.each([
    { guestClaimToken: "retired" },
    { userEmail: "former@guest.openseo.invalid" },
  ])(
    "rejects refresh of an otherwise valid former guest grant (%o)",
    async (legacy) => {
      const provider = createOpenSeoOAuthProvider(() => new Response("app"));
      await dispatch(provider, new Request("https://app.openseo.so/health"));
      const callback = mocks.options[0]?.tokenExchangeCallback;
      if (!callback) throw new Error("Missing token exchange callback");
      const options = tokenExchangeOptions(["mcp"]);
      const props = {
        openSeoAuth: { ...options.props.openSeoAuth, ...legacy },
      };
      expect(() => callback({ ...options, props })).toThrowError(
        expect.objectContaining({ code: "invalid_grant" }),
      );
    },
  );

  it("lets the provider issue Perplexity a real client secret", async () => {
    const provider = createOpenSeoOAuthProvider(() => new Response("app"));

    await dispatch(
      provider,
      new Request("https://app.openseo.so/api/auth/oauth2/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "Perplexity",
          redirect_uris: ["https://www.perplexity.ai/api/mcp/oauth/callback"],
        }),
      }),
    );

    await expect(mocks.requests[0]?.json()).resolves.toMatchObject({
      token_endpoint_auth_method: "client_secret_post",
    });
  });

  it("includes the authorization-server issuer when consent is denied", async () => {
    const provider = createOpenSeoOAuthProvider(() => new Response("app"));
    await dispatch(provider, new Request("https://app.openseo.so/health"));

    const response = await invokeDefaultHandler(
      new Request("https://app.openseo.so/api/oauth/consent", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://app.openseo.so",
        },
        body: JSON.stringify({ accept: false, query: "state=state-1" }),
      }),
      {
        OAUTH_PROVIDER: {
          parseAuthRequest: () =>
            Promise.resolve({
              clientId: "client-1",
              redirectUri: "https://client.example/callback",
              scope: ["mcp"],
              state: "state-1",
              issuer: "https://app.openseo.so",
            }),
        },
      },
    );

    const body = z
      .object({ redirectTo: z.string().url() })
      .parse(await response.json());
    expect(
      Object.fromEntries(new URL(body.redirectTo).searchParams),
    ).toMatchObject({
      error: "access_denied",
      state: "state-1",
      iss: "https://app.openseo.so",
    });
  });

  it("redirects safe authorization errors with state and issuer, rethrowing anything else", async () => {
    const provider = createOpenSeoOAuthProvider(() => new Response("app"));
    await dispatch(provider, new Request("https://app.openseo.so/health"));

    const response = await invokeDefaultHandler(
      new Request("https://app.openseo.so/api/auth/oauth2/authorize"),
      {
        OAUTH_PROVIDER: {
          parseAuthRequest: () =>
            Promise.reject(
              new ProviderAuthorizationError("invalid_scope", {
                description: "Unsupported scope",
                redirectUri: "https://client.example/callback",
                state: "state-1",
                issuer: "https://app.openseo.so",
              }),
            ),
        },
      },
    );

    expect(response.status).toBe(302);
    const location = response.headers.get("Location");
    if (!location) throw new Error("Missing OAuth redirect");
    expect(Object.fromEntries(new URL(location).searchParams)).toMatchObject({
      error: "invalid_scope",
      error_description: "Unsupported scope",
      state: "state-1",
      iss: "https://app.openseo.so",
    });

    // Anything other than a provider AuthorizationError is not a client error.
    await expect(
      invokeDefaultHandler(
        new Request("https://app.openseo.so/api/auth/oauth2/authorize"),
        {
          OAUTH_PROVIDER: {
            parseAuthRequest: () =>
              Promise.reject(new Error("internal storage detail")),
          },
        },
      ),
    ).rejects.toThrow("internal storage detail");
  });

  it("moves www pages to the canonical host but leaves MCP in place", async () => {
    const provider = createOpenSeoOAuthProvider(() => new Response("app"));

    const page = await dispatch(
      provider,
      new Request("https://www.app.openseo.so/sign-in?redirect=%2Fp%2F1"),
    );
    expect(page.status).toBe(308);
    expect(page.headers.get("Location")).toBe(
      "https://app.openseo.so/sign-in?redirect=%2Fp%2F1",
    );

    await dispatch(provider, new Request("https://www.app.openseo.so/mcp"));
    expect(mocks.requests.map((request) => request.url)).toEqual([
      "https://www.app.openseo.so/mcp",
    ]);
  });

  it("leaves the former guest endpoint to the app router", async () => {
    const provider = createOpenSeoOAuthProvider(
      () => new Response(null, { status: 404 }),
    );
    await dispatch(provider, new Request("https://app.openseo.so/health"));
    const response = await invokeDefaultHandler(
      new Request("https://app.openseo.so/api/oauth/guest", { method: "POST" }),
      {},
    );
    expect(response.status).toBe(404);
  });

  it("sends every signed-out client to sign in and preserves its authorization request", async () => {
    const provider = createOpenSeoOAuthProvider(() => new Response("app"));
    await dispatch(provider, new Request("https://app.openseo.so/health"));
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- existing nested helper
    const authorize = async (query: string, clientId = "client-1") => {
      const response = await invokeDefaultHandler(
        new Request(`https://app.openseo.so/api/auth/oauth2/authorize${query}`),
        {
          OAUTH_PROVIDER: {
            parseAuthRequest: () =>
              Promise.resolve({
                clientId,
                redirectUri: "https://chatgpt.com/callback",
              }),
          },
        },
      );
      return new URL(response.headers.get("Location") ?? "");
    };

    const ordinary = await authorize("?state=1");
    expect(ordinary.pathname).toBe("/sign-in");
    expect(ordinary.searchParams.get("redirect")).toBe(
      "/api/auth/oauth2/authorize?state=1",
    );

    const signIn = await authorize("?state=1&target_flow=chatgpt_siwc");
    expect(signIn.pathname).toBe("/sign-in");
    expect(signIn.searchParams.get("redirect")).toBe(
      "/api/auth/oauth2/authorize?state=1&target_flow=chatgpt_siwc",
    );

    const cimdSignIn = await authorize(
      "?state=2",
      "HTTPS://agent.example/agent.json",
    );
    expect(cimdSignIn.pathname).toBe("/sign-in");
  });
});
