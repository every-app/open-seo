import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, beforeEach, expect, it, type Mock, vi } from "vitest";
import { autumn } from "@/server/billing/autumn";
import { deleteOauthGrants } from "@/server/account-deletion/storage";
import {
  hasTransactionalEmail,
  sendAccountDeletionScheduledEmail,
  sendAccountKeptEmail,
} from "@/server/email/transactional";
import { DELETION_DELAY_MS } from "@/shared/account-deletion";
import { handleStaffRequest } from "./staffSite";

// The real services over migrated SQLite, and real token checks. Only the
// vendors are fake, Cloudflare Access's key server among them.
const env = vi.hoisted((): Record<string, string> => ({}));
const fixture = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  return createAiVisibilityTestDb();
});
vi.mock("cloudflare:workers", () => ({ env, waitUntil: vi.fn() }));
vi.mock("@/db", () => ({ db: fixture.db }));
vi.mock("@/db/runBatch", () => ({ runBatch: fixture.runBatch }));
vi.mock("@/lib/auth", () => ({ getAuth: vi.fn(), getHostedBaseUrl: vi.fn() }));
vi.mock("@/server/mcp/server", () => ({ createOpenSeoMcpServer: vi.fn() }));
vi.mock("@/server/billing/autumn", () => ({
  autumn: {
    customers: { get: vi.fn() },
    invoices: { list: vi.fn(async () => ({ list: [] })) },
    billing: { update: vi.fn() },
  },
}));
vi.mock("@/server/email/transactional", () => ({
  hasTransactionalEmail: vi.fn(() => true),
  sendAccountDeletionScheduledEmail: vi.fn(async () => {}),
  sendAccountKeptEmail: vi.fn(async () => {}),
}));
vi.mock("@/server/lib/posthog", () => ({
  captureServerEvent: vi.fn(async () => {}),
  captureServerError: vi.fn(async () => {}),
}));
vi.mock("@/server/account-deletion/storage", () => ({
  deleteOauthGrants: vi.fn(),
}));

const ORIGIN = "https://staff.example.com";
const TEAM = "https://team.cloudflareaccess.com";
const HOUR_MS = 60 * 60 * 1000;
const ctx: ExecutionContext = {
  waitUntil() {},
  passThroughOnException() {},
  props: {},
};
const { publicKey, privateKey } = await generateKeyPair("RS256");
const keys = [{ ...(await exportJWK(publicKey)), alg: "RS256" }];
vi.stubGlobal("fetch", async (url: string | URL) =>
  String(url) === `${TEAM}/cdn-cgi/access/certs`
    ? Response.json({ keys })
    : new Response(null, { status: 404 }),
);
const stranger = await generateKeyPair("RS256");
afterAll(() => fixture.client.close());

beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  Object.assign(env, { TEAM_DOMAIN: TEAM, STAFF_ACCESS_AUD: "staff" });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only the fields the services read
  (autumn.customers.get as Mock).mockResolvedValue({
    flags: { paid_plan: { planId: "base-plan" } },
    subscriptions: [
      {
        planId: "base-plan",
        status: "active",
        pastDue: false,
        canceledAt: null,
        currentPeriodEnd: Date.UTC(2027, 0, 5),
      },
    ],
  });
  await fixture.client.executeMultiple(`
    DELETE FROM user; DELETE FROM organization;
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES
      ('ada', '<b>Ada</b>', 'ada@example.com', 1, 0, 0),
      ('bob', 'Bob', 'bob@example.com', 1, 0, 0);
    INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at)
      VALUES ('a1', 'g', 'google', 'ada', 0, 0);
    INSERT INTO organization (id, name, slug, created_at) VALUES
      ('solo', 'Ada Ltd', 'solo', 0), ('team', 'Team', 'team', 0);
    INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES
      ('m1', 'solo', 'ada', 'owner', 0),
      ('m2', 'team', 'bob', 'owner', 0),
      ('m3', 'team', 'ada', 'member', 0);
    INSERT INTO session (id, token, user_id, expires_at, created_at, updated_at)
      VALUES ('s1', 't', 'ada', 9999999999999, 0, 0);
  `);
});

const signIn = (
  audience: string,
  { email = "staff@example.com", issuer = TEAM, key = privateKey } = {},
) =>
  new SignJWT({ email })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setExpirationTime("1m")
    .sign(key);

async function send(
  path: string,
  init: RequestInit & { token?: string | null } = {},
) {
  const { token = await signIn("staff"), ...rest } = init;
  const headers = new Headers(rest.headers);
  if (token) headers.set("cf-access-jwt-assertion", token);
  return handleStaffRequest(
    new Request(ORIGIN + path, { redirect: "manual", ...rest, headers }),
    env,
    ctx,
  );
}
const post = (
  path: string,
  fields: Record<string, string> = {},
  options: { token?: string | null; origin?: string } = {},
) =>
  send(path, {
    method: "POST",
    body: new URLSearchParams(fields),
    headers: { origin: options.origin ?? ORIGIN },
    ...("token" in options ? { token: options.token } : {}),
  });
const mcp = (
  method: string,
  params: object,
  {
    headers = {},
    ...options
  }: { headers?: object; token?: string | null } = {},
) =>
  send("/mcp", {
    ...options,
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
const DELETE_ADA = {
  name: "delete_account",
  arguments: { accountId: "ada", email: "ada@example.com" },
};
/** What a tool told the AI client, and whether as an error. */
async function callTool(name: string, args: object) {
  const response = await mcp("tools/call", { name, arguments: args });
  const { result } = await response.json<{
    result: { content: { text: string }[]; isError?: boolean };
  }>();
  return { text: result.content[0].text, isError: result.isError ?? false };
}

const schedule = (requestedAt: number, deleteAfter: number) =>
  fixture.client.execute({
    sql: "INSERT INTO account_deletion_requests (user_id, requested_at, delete_after) VALUES ('ada', ?, ?)",
    args: [
      new Date(requestedAt).toISOString(),
      new Date(deleteAfter).toISOString(),
    ],
  });
const count = async (table: string) =>
  (await fixture.client.execute(`SELECT * FROM ${table}`)).rows.length;

it.each([
  ["no Access token", null],
  ["another team's token", await signIn("staff", { issuer: "https://x.test" })],
  ["another application's token", await signIn("other")],
  [
    "a token Access didn't sign",
    await signIn("staff", { key: stranger.privateKey }),
  ],
  [
    "a service token, which names no person",
    await signIn("staff", { email: "" }),
  ],
])("does nothing for %s", async (_name, token) => {
  const seen = await send("/accounts/ada", { token });
  const clicked = await post("/accounts/ada/delete", {}, { token });
  const called = await mcp("tools/call", DELETE_ADA, { token });
  expect([seen, clicked, called].map((r) => r.status)).toEqual([403, 403, 403]);
  expect(await count("account_deletion_requests")).toBe(0);
});

it("does nothing for a form on another site", async () => {
  const origin = "https://app.example.com";
  const response = await post("/accounts/ada/delete", {}, { origin });
  expect(response.status).toBe(404);
  expect(await count("account_deletion_requests")).toBe(0);
});

it("is closed until its Access application is set", async () => {
  env.STAFF_ACCESS_AUD = "";
  expect((await send("/")).status).toBe(403);
});

it("finds an account by its email, in any case", async () => {
  const found = await post("/", { email: " Ada@Example.com " });
  expect(found.status).toBe(303);
  expect(found.headers.get("location")).toBe("/accounts/ada");

  const page = await (await send("/accounts/ada")).text();
  expect(page).toContain("base-plan, active, renews January 5, 2027");
  expect(page).toContain("bob@example.com");
  expect(page).toContain("&lt;b&gt;Ada&lt;/b&gt;");
  expect(page).not.toContain("<b>Ada");
});

it("deletes like the settings page: stops the plan, signs out, waits, emails", async () => {
  expect((await post("/accounts/ada/delete")).status).toBe(303);
  expect(autumn.billing.update).toHaveBeenCalledExactlyOnceWith({
    customerId: "solo",
    planId: "base-plan",
    cancelAction: "cancel_end_of_cycle",
  });
  expect(sendAccountDeletionScheduledEmail).toHaveBeenCalledWith(
    expect.objectContaining({ email: "ada@example.com" }),
  );
  expect(await count("session")).toBe(0);
  expect(await count("user")).toBe(2);

  // Restores with what the page's own form sends.
  const page = await (await send("/accounts/ada")).text();
  const requestedAt = /name="requestedAt" value="([^"]+)"/.exec(page)?.[1];
  const restored = await post("/accounts/ada/restore", {
    requestedAt: requestedAt ?? "",
  });
  expect(restored.headers.get("location")).toBe(
    "/accounts/ada?restored=emailed",
  );
  expect(await count("account_deletion_requests")).toBe(0);
});

it("won't undo a later request from a page that shows an earlier one", async () => {
  const now = Date.now();
  await schedule(now, now + DELETION_DELAY_MS);
  const response = await post("/accounts/ada/restore", {
    requestedAt: new Date(now - HOUR_MS).toISOString(),
  });
  expect(response.status).toBe(409);
  expect(await count("account_deletion_requests")).toBe(1);
});

it("won't restore an account whose erasure already failed once", async () => {
  const requestedAt = Date.now() - DELETION_DELAY_MS - HOUR_MS;
  await schedule(requestedAt, Date.now() + 23 * HOUR_MS);
  const response = await post("/accounts/ada/restore", {
    requestedAt: new Date(requestedAt).toISOString(),
  });
  expect(response.status).toBe(409);
  expect(await count("account_deletion_requests")).toBe(1);
});

it("won't delete the owner of a workspace others use", async () => {
  expect(await (await send("/accounts/bob")).text()).not.toContain("<form");
  const response = await post("/accounts/bob/delete");
  expect(response.status).toBe(409);
  expect(await response.text()).toContain(
    "The account owns a workspace that has other members",
  );
  expect(await count("account_deletion_requests")).toBe(0);
});

it("keeps the email out of the logs when a lookup fails", async () => {
  await fixture.client.execute("ALTER TABLE user RENAME TO user_away");
  try {
    const email = "ada@example.com";
    expect((await post("/", { email })).status).toBe(500);
    const found = await callTool("find_account", { email });
    expect(found.text).toBe(
      "Something failed. Look the account up again before you retry.",
    );
    const logged = vi.mocked(console.error).mock.calls.flat().map(String);
    expect(logged).toEqual([
      "[staff] find failed",
      "[staff] find_account failed",
    ]);
    expect(logged.join()).not.toContain("ada@");
  } finally {
    await fixture.client.execute("ALTER TABLE user_away RENAME TO user");
  }
});

it("tells an AI client which tools change something", async () => {
  const listed = await (
    await mcp("tools/list", {})
  ).json<{ result: { tools: { name: string; annotations: object }[] } }>();
  expect(listed.result.tools).toMatchObject([
    { name: "find_account", annotations: { readOnlyHint: true } },
    { name: "restore_account", annotations: { readOnlyHint: false } },
    { name: "delete_account", annotations: { destructiveHint: true } },
  ]);
});

it("lets an AI client find, delete and restore an account", async () => {
  const email = "ada@example.com";
  const found = await callTool("find_account", { email });
  expect(found.text).toContain(`${ORIGIN}/accounts/ada`);

  const deleted = await callTool("delete_account", { accountId: "ada", email });
  expect(deleted.text).toContain("deleteAfter");

  const again = await callTool("find_account", { email });
  const requestedAt = /"requestedAt":"([^"]+)"/.exec(again.text)?.[1];
  const restored = await callTool("restore_account", {
    accountId: "ada",
    requestedAt,
  });
  expect(restored).toEqual({
    text: '{"restored":true,"emailed":true}',
    isError: false,
  });
  expect(sendAccountKeptEmail).toHaveBeenCalledExactlyOnceWith(email);
  expect(await count("account_deletion_requests")).toBe(0);

  const logged = vi.mocked(console.log).mock.calls.flat().map(String);
  expect(logged).toEqual([
    "[staff] staff@example.com is deleting ada",
    "[staff] staff@example.com scheduled the deletion of ada",
    "[staff] staff@example.com is restoring ada",
    "[staff] staff@example.com restored ada",
  ]);
});

it.each([
  [
    "the id and the email are different accounts",
    { accountId: "ada", email: "bob@example.com" },
    "another email",
  ],
  [
    "others use the workspace it owns",
    { accountId: "bob", email: "bob@example.com" },
    "other members",
  ],
])("won't let an AI client delete when %s", async (_name, args, reason) => {
  const refused = await callTool("delete_account", args);
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain(reason);
  expect(await count("account_deletion_requests")).toBe(0);
});

it.each([
  [
    "isn't set up",
    () => vi.mocked(hasTransactionalEmail).mockReturnValueOnce(false),
  ],
  [
    "fails",
    () =>
      vi.mocked(sendAccountKeptEmail).mockRejectedValueOnce(new Error("400")),
  ],
])("restores, and says so, when the email %s", async (_name, breakEmail) => {
  breakEmail();
  const now = Date.now();
  await schedule(now, now + DELETION_DELAY_MS);
  const restored = await post("/accounts/ada/restore", {
    requestedAt: new Date(now).toISOString(),
  });
  expect(await count("account_deletion_requests")).toBe(0);
  const page = await send(restored.headers.get("location") ?? "");
  expect(await page.text()).toContain("They got no email");
});

it.each([
  ["Autumn", () => vi.mocked(autumn.billing.update)],
  ["removing AI connections", () => vi.mocked(deleteOauthGrants)],
])(
  "schedules nothing when %s fails, and logs who tried",
  async (_name, step) => {
    step().mockRejectedValueOnce(new Error("down"));
    const { isError } = await callTool(DELETE_ADA.name, DELETE_ADA.arguments);
    expect(isError).toBe(true);
    expect(await count("account_deletion_requests")).toBe(0);
    expect(await count("session")).toBe(1);
    expect(sendAccountDeletionScheduledEmail).not.toHaveBeenCalled();
    expect(vi.mocked(console.log).mock.calls).toEqual([
      ["[staff] staff@example.com is deleting ada"],
    ]);
  },
);

const VERSION = "2026-07-28";
it.each([
  ["an older", {}, {}],
  [
    "a 2026-07-28",
    {
      "io.modelcontextprotocol/protocolVersion": VERSION,
      "io.modelcontextprotocol/clientCapabilities": {},
    },
    {
      "mcp-protocol-version": VERSION,
      "mcp-method": "tools/call",
      "mcp-name": "delete_account",
    },
  ],
])(
  "answers %s MCP client, but not from another origin",
  async (_name, _meta, headers) => {
    const call = (origin: object) =>
      mcp(
        "tools/call",
        { ...DELETE_ADA, _meta },
        { headers: { ...headers, ...origin } },
      );
    for (const origin of [
      "https://app.example.com",
      "http://staff.example.com",
      `${ORIGIN}:8443`,
      "",
      "null",
    ]) {
      expect((await call({ origin })).status).toBe(403);
    }
    expect(await count("account_deletion_requests")).toBe(0);

    expect((await call({})).status).toBe(200);
    expect(await count("account_deletion_requests")).toBe(1);
  },
);
