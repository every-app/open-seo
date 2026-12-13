import { afterAll, expect, it, vi } from "vitest";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getAuth } from "@/lib/auth";
import { createBaseAuthConfig } from "@/lib/auth-config";
import { resolveHostedContext } from "@/middleware/ensure-user/hosted";
import { getAccessibleProject } from "@/server/features/projects/services/projects";
import { transferOrganizationOwnership } from "./ownership-transfer";
import { AuthRepository } from "./repositories/AuthRepository";

// Issue real pre-retirement session cookies against the same migrated SQLite
// database as the product. Only the old issuer can create these fixtures.
const fixture = await vi.hoisted(async () => {
  const { createClient } = await import("@libsql/client");
  const { drizzle } = await import("drizzle-orm/libsql");
  const { readFileSync, readdirSync } = await import("node:fs");
  const { sort } = await import("remeda");
  const schema = await import("@/db/d1/schema");
  const client = createClient({ url: "file::memory:" });
  const migrations = readdirSync("drizzle/sqlite").filter((file) =>
    file.endsWith(".sql"),
  );
  for (const file of sort(migrations, (a, b) => a.localeCompare(b))) {
    await client.executeMultiple(
      readFileSync("drizzle/sqlite/" + file, "utf8"),
    );
  }
  return {
    client,
    schema,
    db: drizzle(client, { schema }),
    secret: crypto.randomUUID(),
  };
});
vi.mock("cloudflare:workers", () => ({
  env: {
    DATABASE_PROVIDER: "d1",
    AUTH_MODE: "hosted",
    BETTER_AUTH_URL: "http://localhost",
    BETTER_AUTH_SECRET: fixture.secret,
    BYPASS_EMAIL_VERIFICATION: "true",
    GOOGLE_CLIENT_ID: "synthetic",
    GOOGLE_CLIENT_SECRET: "synthetic",
  },
  waitUntil: vi.fn(),
}));
vi.mock("@/db/d1/client", () => ({ d1Db: fixture.db }));
vi.mock("@/server/billing/billing-account", () => ({
  initializeOrganizationBilling: vi.fn(),
}));
vi.mock("@/db/pg/client", () => ({ pgDb: null }));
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
vi.mock("@/server/auth/disposable-email", () => ({
  assertSignUpEmailAccepted: vi.fn(),
}));
vi.mock("@/server/stripe-projects/login-plugin", () => ({
  stripeProjectsLoginPlugin: () => ({ id: "fixture" }),
}));
vi.mock("@/server/auth/sign-up-analytics", () => ({
  captureSignUpCompleted: vi.fn().mockResolvedValue(undefined),
  saveSignUpSource: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/server/lib/posthog", () => ({}));
const auth = getAuth();
const legacy = betterAuth({
  ...createBaseAuthConfig(),
  // Every historical guest ID was a UUID without hyphens.
  advanced: {
    database: { generateId: () => crypto.randomUUID().replaceAll("-", "") },
  },
  baseURL: "http://localhost",
  secret: fixture.secret,
  database: drizzleAdapter(fixture.db, {
    provider: "sqlite",
    schema: fixture.schema,
  }),
  session: { cookieCache: { enabled: true, maxAge: 300 } },
});
afterAll(() => fixture.client.close());

const sql = async (query: string, ...args: string[]) =>
  (await fixture.client.execute({ sql: query, args })).rows;

function cookies(headers: Headers) {
  return headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}
async function account(name: string, domain = "example.test") {
  const body = {
    email: name + "@" + domain,
    password: crypto.randomUUID(),
    name,
  };
  const { response, headers } = await legacy.api.signUpEmail({
    body,
    returnHeaders: true,
  });
  return { id: response.user.id, body, cookie: cookies(headers) };
}
async function recordGuest(id: string, claimant: string | null = null) {
  const token = crypto.randomUUID().replaceAll("-", "") + "a".repeat(11);
  await fixture.client.execute({
    sql: "INSERT INTO guest_accounts (user_id, ip_hash, claim_token, claimed_by_user_id, created_at) VALUES (?,?,?,?,?)",
    args: [id, id, token, claimant, new Date().toISOString()],
  });
  return token;
}

it("ignores both claim cookies and a cached guest session without touching the old workspace", async () => {
  const guest = await account("retired");
  const token = await recordGuest(guest.id);
  await sql(
    "INSERT INTO organization (id, name, slug, created_at) VALUES ('old', 'Old', 'old', 0)",
  );
  await sql(
    "INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ('former', 'old', ?, 'owner', 0)",
    guest.id,
  );
  await sql(
    "INSERT INTO projects (id,organization_id,name) VALUES ('work','old','Work')",
  );
  const headers = new Headers({
    cookie:
      guest.cookie +
      "; openseo_guest_claim=" +
      token +
      "; __Host-openseo_guest_claim=" +
      token +
      "; openseo_has_account=1",
  });
  const real = await account("person");
  const signedIn = await auth.api.signInEmail({
    body: real.body,
    headers,
    returnHeaders: true,
  });
  const person = await resolveHostedContext(
    new Headers({ cookie: cookies(signedIn.headers) }),
  );
  expect(person.userId).toBe(real.id);
  expect(person.organizationId).not.toBe("old");
  expect(
    await sql("SELECT user_id,role FROM member WHERE organization_id='old'"),
  ).toEqual([{ user_id: guest.id, role: "owner" }]);
  expect(
    await sql("SELECT organization_id FROM projects WHERE id='work'"),
  ).toEqual([{ organization_id: "old" }]);
  expect(
    await sql(
      "SELECT claimed_by_user_id FROM guest_accounts WHERE user_id=?",
      guest.id,
    ),
  ).toEqual([{ claimed_by_user_id: null }]);
});

it("denies an original guest ID even if the placeholder address changed", async () => {
  const guest = await account("renamed");
  await recordGuest(guest.id);
  const headers = new Headers({ cookie: guest.cookie });
  expect(guest.cookie).toContain("session_data=");
  expect(await legacy.api.getSession({ headers })).toMatchObject({
    user: { id: guest.id },
  });
  await expect(resolveHostedContext(headers)).rejects.toMatchObject({
    code: "UNAUTHENTICATED",
  });
  const response = await auth.handler(
    new Request("http://localhost/api/auth/get-session", { headers }),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toBeNull();
  await expect(auth.api.listOrganizations({ headers })).rejects.toMatchObject({
    status: "UNAUTHORIZED",
  });
  await expect(
    auth.api.signInEmail({ body: guest.body }),
  ).rejects.toMatchObject({ status: "UNAUTHORIZED" });
});

it("keeps the transferred workspace and projects accessible to the previous claimant", async () => {
  const claimant = await account("returning");
  // A completed claim left the history row, transferred the membership
  // and removed the guest user. Only the claimant can still sign in.
  const guestId = crypto.randomUUID().replaceAll("-", "");
  const token = await recordGuest(guestId, claimant.id);
  await sql(
    "INSERT INTO organization (id, name, slug, created_at) VALUES ('claimed', 'Claimed', 'claimed', 0)",
  );
  await sql(
    "INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ('owner', 'claimed', ?, 'owner', 0)",
    claimant.id,
  );
  await sql(
    "INSERT INTO projects (id,organization_id,name) VALUES ('saved', 'claimed', 'Saved')",
  );
  const { headers } = await auth.api.signInEmail({
    body: claimant.body,
    headers: new Headers({ cookie: "openseo_guest_claim=" + token }),
    returnHeaders: true,
  });
  const context = await resolveHostedContext(
    new Headers({ cookie: cookies(headers) }),
  );
  expect(context).toMatchObject({
    userId: claimant.id,
    organizationId: "claimed",
    role: "owner",
  });
  await expect(getAccessibleProject(context, "saved")).resolves.toMatchObject({
    name: "Saved",
  });
  expect(await AuthRepository.getMembership(guestId, "claimed")).toBeNull();
});

it("keeps an earlier claimant signed in and refuses a transfer to a retired member", async () => {
  const real = await account("claimant");
  const guest = await account("stale");
  await recordGuest(guest.id, real.id);
  const person = await resolveHostedContext(
    new Headers({ cookie: real.cookie }),
  );
  expect(person.userId).toBe(real.id);
  await sql(
    "INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ('stale', ?, ?, 'member', 0)",
    person.organizationId,
    guest.id,
  );
  expect(
    await AuthRepository.getMembership(guest.id, person.organizationId),
  ).toBeNull();
  await expect(
    transferOrganizationOwnership(person, "stale"),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(
    await AuthRepository.getMembership(real.id, person.organizationId),
  ).toEqual({ role: "owner" });
});

it("rejects a placeholder without a guest row, with or without the session cache", async () => {
  const guest = await account("placeholder", "guest.openseo.invalid");
  const tokenOnly = guest.cookie
    .split("; ")
    .filter((c) => !c.includes("session_data="))
    .join("; ");
  for (const cookie of [guest.cookie, tokenOnly]) {
    const headers = new Headers({ cookie });
    expect(await legacy.api.getSession({ headers })).toBeTruthy();
    expect(await auth.api.getSession({ headers })).toBeNull();
  }
  await expect(
    auth.api.signInEmail({ body: guest.body }),
  ).rejects.toMatchObject({ status: "UNAUTHORIZED" });
  await expect(
    auth.api.signUpEmail({
      body: { ...guest.body, email: "new@guest.openseo.invalid" },
    }),
  ).rejects.toMatchObject({ status: "FORBIDDEN" });
});

it("registers a new account with a stale claim cookie and leaves the historical record alone", async () => {
  const guest = await account("signup-guest", "guest.openseo.invalid");
  const token = await recordGuest(guest.id);
  const { response, headers } = await auth.api.signUpEmail({
    body: {
      name: "New",
      email: "new@example.test",
      password: crypto.randomUUID(),
    },
    headers: new Headers({ cookie: "__Host-openseo_guest_claim=" + token }),
    returnHeaders: true,
  });
  expect(cookies(headers)).not.toContain("openseo_has_account");
  expect(
    await resolveHostedContext(new Headers({ cookie: cookies(headers) })),
  ).toMatchObject({ userId: response.user.id, role: "owner" });
  expect(
    await sql(
      "SELECT claimed_by_user_id FROM guest_accounts WHERE user_id=?",
      guest.id,
    ),
  ).toEqual([{ claimed_by_user_id: null }]);
});
