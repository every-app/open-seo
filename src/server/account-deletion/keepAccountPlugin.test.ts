import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { getAuth } from "@/lib/auth";
import {
  hasTransactionalEmail,
  sendAccountKeptEmail,
} from "@/server/email/transactional";
import {
  ACCOUNT_DELETION_KEEPABLE_ERROR,
  ACCOUNT_DELETION_SCHEDULED_ERROR,
  DELETION_DELAY_MS,
} from "@/shared/account-deletion";
import { AccountDeletionRepository } from "./AccountDeletionRepository";

// The app's own Better Auth instance over migrated SQLite, so the cookie
// crosses the real sign-in and callback handlers. Only the network is fake.
const HOUR_MS = 60 * 60 * 1000;
const ORIGIN = "http://localhost";
vi.mock("cloudflare:workers", () => ({
  env: {
    DATABASE_PROVIDER: "d1",
    AUTH_MODE: "hosted",
    BETTER_AUTH_URL: "http://localhost",
    BETTER_AUTH_SECRET: "synthetic-secret-for-this-test-only",
    BYPASS_EMAIL_VERIFICATION: "true",
    GOOGLE_CLIENT_ID: "client",
    GOOGLE_CLIENT_SECRET: "synthetic",
    OPENAI_SIWC_CLIENT_ID: "client",
  },
  waitUntil: vi.fn(),
}));
const fixture = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return createAiVisibilityTestDb();
});
vi.mock("@/db/d1/client", async () => {
  const { drizzle } = await import("drizzle-orm/libsql");
  const schema = await import("@/db/schema");
  return { d1Db: drizzle(fixture.client, { schema }) };
});
vi.mock("@/db/pg/client", () => ({ pgDb: null }));
vi.mock("@/server/billing/billing-account", () => ({
  initializeOrganizationBilling: vi.fn(),
}));
vi.mock("@/server/referrals/dub", () => ({
  markDubReferredOrganization: vi.fn(),
  captureDubReferralSignup: vi.fn(),
}));
vi.mock("@/server/referrals/meta", () => ({
  markMetaSignupOrganization: vi.fn(),
  captureMetaSignup: vi.fn(),
}));
vi.mock("@/server/features/google/GoogleAccountService", () => ({
  GoogleAccountService: {},
}));
vi.mock("@/server/email/loops", () => ({ upsertHostedSignupContact: vi.fn() }));
vi.mock("@/server/email/transactional", () => ({
  hasTransactionalEmail: vi.fn(),
  sendAccountKeptEmail: vi.fn(),
}));
vi.mock("@/server/auth/disposable-email", () => ({
  assertSignUpEmailAccepted: vi.fn(),
}));
vi.mock("@/server/auth/sign-up-analytics", () => ({
  captureSignUpCompleted: vi.fn().mockResolvedValue(undefined),
  saveSignUpSource: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/server/lib/posthog", () => ({
  captureServerEvent: vi.fn(),
  captureServerError: vi.fn(),
}));

const account = {
  name: "Ada",
  email: "ada@example.com",
  password: "a-long-test-password",
};
const signer = await generateKeyPair("RS256");
const jwks = {
  keys: [{ ...(await exportJWK(signer.publicKey)), kid: "k1" }],
};
let idToken = "";
let userId = "";
afterAll(() => fixture.client.close());

beforeEach(async () => {
  vi.mocked(hasTransactionalEmail).mockReturnValue(true);
  vi.mocked(sendAccountKeptEmail).mockResolvedValue();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) =>
    new Request(input).url.endsWith("/jwks.json")
      ? Response.json(jwks)
      : Response.json({ id_token: idToken, token_type: "Bearer" }),
  );
  await fixture.client.execute("DELETE FROM user");
  const signUp = await post("/sign-up/email", account);
  userId = (await signUp.json<{ user: { id: string } }>()).user.id;
  await fixture.client.execute("UPDATE user SET email_verified = 1");
});

const post = (
  path: string,
  body: object = {},
  headers: { cookie?: string } = {},
) =>
  getAuth().handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );

const cookies = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");

const scheduleDeletion = (requestedAt: number, deleteAfter?: number) =>
  AccountDeletionRepository.createRequest({
    userId,
    requestedAt: new Date(requestedAt).toISOString(),
    deleteAfter: new Date(
      deleteAfter ?? requestedAt + DELETION_DELAY_MS,
    ).toISOString(),
    soloOrganizationIds: [],
  });

const isScheduled = async () =>
  (await AccountDeletionRepository.getRequest(userId)) !== null;

const signInWithPassword = () => post("/sign-in/email", account);

async function signInWith(provider: "google" | "chatgpt") {
  const start =
    provider === "google"
      ? await post("/sign-in/social", { provider, callbackURL: "/app" })
      : await post("/sign-in/oauth2", {
          providerId: provider,
          callbackURL: "/app",
        });
  const { url } = await start.json<{ url: string }>();
  const sent = new URL(url).searchParams;
  idToken = await new SignJWT({
    email: account.email,
    email_verified: true,
    name: account.name,
    nonce: sent.get("nonce"),
  })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer("https://auth.openai.com")
    .setAudience("client")
    .setSubject(`${provider}-sub`)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(signer.privateKey);
  const callback =
    provider === "google" ? "callback/google" : "oauth2/callback/chatgpt";
  return getAuth().handler(
    new Request(
      `${ORIGIN}/api/auth/${callback}?code=c&state=${sent.get("state")}`,
      { headers: { cookie: cookies(start) } },
    ),
  );
}

const keep = (cookie: string) => post("/keep-account", {}, { cookie });

it.each([
  ["password", signInWithPassword],
  ["Google", () => signInWith("google")],
  ["ChatGPT", () => signInWith("chatgpt")],
])(
  "keeps an account from a refused %s sign-in, once",
  async (_name, signIn) => {
    await scheduleDeletion(Date.now());

    const refused = await signIn();
    const location = refused.headers.get("location");
    if (location) {
      const { pathname, searchParams } = new URL(location);
      expect(pathname).toBe("/auth-error");
      expect(searchParams.get("error")).toBe(ACCOUNT_DELETION_KEEPABLE_ERROR);
    } else {
      expect(await refused.json()).toMatchObject({
        code: ACCOUNT_DELETION_KEEPABLE_ERROR,
      });
    }
    expect(cookies(refused)).not.toContain("session_token");
    expect(
      refused.headers.getSetCookie().find((c) => c.includes("keep_account")),
    ).toMatch(/Max-Age=600; Path=\/; HttpOnly; SameSite=Lax$/);

    const kept = await keep(cookies(refused));
    expect(await kept.json()).toEqual({ outcome: "kept" });
    expect(kept.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(await isScheduled()).toBe(false);
    // A second click, when the first answer never arrived.
    expect(await (await keep(cookies(refused))).json()).toEqual({
      outcome: "kept",
    });
    expect(sendAccountKeptEmail).toHaveBeenCalledExactlyOnceWith(account.email);
    expect(cookies(await signIn())).toContain("session_token");

    // The same cookie can't undo a deletion asked for later.
    await scheduleDeletion(Date.now() + 1000);
    expect(await (await keep(cookies(refused))).json()).toEqual({
      outcome: "too_late",
    });
    expect(await isScheduled()).toBe(true);
  },
);

it.each([
  ["is under an hour away", HOUR_MS - DELETION_DELAY_MS, undefined],
  // The cron moved the date after a run that may have erased part of it.
  ["already failed once", -DELETION_DELAY_MS, 24 * HOUR_MS],
])("is too late when the erasure %s", async (_name, asked, due) => {
  const now = Date.now();
  await scheduleDeletion(now + asked, due && now + due);

  const answer = await keep(cookies(await signInWithPassword()));

  expect(await answer.json()).toEqual({ outcome: "too_late" });
  expect(await isScheduled()).toBe(true);
  expect(sendAccountKeptEmail).not.toHaveBeenCalled();
});

it("is off without the owner's warning email", async () => {
  await scheduleDeletion(Date.now());
  const earlier = cookies(await signInWithPassword());
  vi.mocked(hasTransactionalEmail).mockReturnValue(false);

  const refused = await signInWithPassword();

  expect(await refused.json()).toMatchObject({
    code: ACCOUNT_DELETION_SCHEDULED_ERROR,
  });
  expect(cookies(refused)).not.toContain("keep_account");
  expect(await (await keep(earlier)).json()).toEqual({ outcome: "signed_out" });
  expect(await isScheduled()).toBe(true);
});

it("asks for a new sign-in once the cookie has expired or was changed", async () => {
  await scheduleDeletion(Date.now());
  const cookie = cookies(await signInWithPassword());

  const changed = await keep(`${cookie}x`);
  expect(await changed.json()).toEqual({ outcome: "signed_out" });

  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 11 * 60 * 1000 });
  const expired = await keep(cookie);
  vi.useRealTimers();
  expect(await expired.json()).toEqual({ outcome: "signed_out" });
  expect(await isScheduled()).toBe(true);
});
