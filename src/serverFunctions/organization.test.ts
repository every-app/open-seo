import { MemberScope } from "@/types/schemas/team";
import type * as Start from "@tanstack/react-start";
import { afterAll, expect, it, vi } from "vitest";
import { sendHostedInvitationEmail } from "@/server/email/transactional";
import { getAuth } from "@/lib/auth";
import { ensureUserMiddleware } from "@/middleware/ensureUser";
import { resolveHostedContext } from "@/middleware/ensure-user/hosted";
import { sendTeamInvitation, setMemberAccess } from "./organization";

vi.mock("cloudflare:workers", () => ({
  env: {
    DATABASE_PROVIDER: "d1",
    KV: { get: vi.fn(), put: vi.fn() },
    AUTH_MODE: "hosted",
    BETTER_AUTH_URL: "http://localhost",
    BETTER_AUTH_SECRET: crypto.randomUUID(),
    BYPASS_EMAIL_VERIFICATION: "true",
    GOOGLE_CLIENT_ID: "synthetic",
    GOOGLE_CLIENT_SECRET: "synthetic",
  },
  waitUntil: vi.fn(),
}));
const fixture = await vi.hoisted(async () => {
  const { createAiVisibilityTestDb } =
    await import("@/server/features/ai-visibility/aiVisibilityTestDb");
  const { drizzle } = await import("drizzle-orm/libsql");
  const schema = await import("@/db/schema");
  const { client } = await createAiVisibilityTestDb();
  return { client, db: drizzle(client, { schema }) };
});
vi.mock("@/db/d1/client", () => ({ d1Db: fixture.db }));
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
  sendHostedInvitationEmail: vi.fn(),
}));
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
afterAll(() => fixture.client.close());

// Supply the request that Start would pass to the server function and run
// project requests through the same middleware as the app.
let headers: Headers;
vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () => new Request("http://localhost", { headers }),
}));
vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...(await importOriginal<typeof Start>()),
  createServerFn: () => ({
    middleware() {
      return this;
    },
    validator() {
      return this;
    },
    handler:
      (handler: (args: { data: unknown; context: unknown }) => unknown) =>
      async ({ data }: { data: unknown }) =>
        handler({ data, context: await resolveHostedContext(headers) }),
  }),
}));

async function signUp(name: string) {
  const result = await auth.api.signUpEmail({
    body: {
      name,
      email: name + "@example.test",
      password: crypto.randomUUID(),
    },
    returnHeaders: true,
  });
  headers = new Headers({
    cookie: result.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; "),
  });
}

async function openProject(projectId: string) {
  // Start types global middleware before a function's validator, so the
  // project input is only available at runtime.
  const middleware: Start.AnyFunctionMiddleware = ensureUserMiddleware;
  const server = middleware.options.server;
  if (typeof server !== "function")
    throw new Error("Missing project middleware");
  const next = vi.fn();
  await server({
    data: { projectId },
    next,
    context: {},
    method: "GET",
    serverFnMeta: { id: "project", name: "project", filename: "project.ts" },
    signal: new AbortController().signal,
  });
  expect(next).toHaveBeenCalledOnce();
  const result: unknown = next.mock.calls[0][0];
  return result;
}

async function team(name: string) {
  await signUp(name);
  const { organizationId } = await resolveHostedContext(headers);
  const email = name + "-recipient@example.test";
  const invite = (projectIds: string[] | null, scope = MemberScope.Full) =>
    sendTeamInvitation({ data: { email, access: { projectIds, scope } } });
  const { invitationId } = await invite(null);
  return { organizationId, invite, invitationId };
}

const accept = (invitationId: string) =>
  auth.api.acceptInvitation({ headers, body: { invitationId } });

it("replaces an admin link with access only to the selected project", async () => {
  const { organizationId, invite, invitationId } = await team("owner");
  await fixture.client.execute({
    sql: "INSERT INTO projects (id,organization_id,name) VALUES ('acme',?,'Acme'),('beta',?,'Beta')",
    args: [organizationId, organizationId],
  });
  const second = await invite(["acme"]);
  await signUp("owner-recipient");
  await expect(accept(invitationId)).rejects.toMatchObject({
    body: { code: "INVITATION_NOT_FOUND" },
  });
  await accept(second.invitationId);
  await expect(openProject("acme")).resolves.toMatchObject({
    context: { organizationId, role: "member", project: { name: "Acme" } },
  });
  await expect(openProject("beta")).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});

it("keeps the picked projects when a read-only invitee gets full access", async () => {
  const { organizationId, invite } = await team("scope");
  const ownerHeaders = headers;
  await fixture.client.execute({
    sql: "INSERT INTO projects (id,organization_id,name) VALUES ('scope-site',?,'Site')",
    args: [organizationId],
  });
  const { invitationId } = await invite(["scope-site"], MemberScope.ReadOnly);
  await signUp("scope-recipient");
  const { member } = await accept(invitationId);
  const viewerHeaders = headers;
  await expect(openProject("scope-site")).resolves.toMatchObject({
    context: { organizationId, role: "viewer" },
  });
  await expect(auth.api.listApiKeys({ headers })).rejects.toMatchObject({
    status: "FORBIDDEN",
  });
  headers = ownerHeaders;
  await setMemberAccess({
    data: {
      memberId: member.id,
      access: { projectIds: ["scope-site"], scope: MemberScope.Full },
    },
  });
  headers = viewerHeaders;
  await expect(openProject("scope-site")).resolves.toMatchObject({
    context: { organizationId, role: "member" },
  });
  await expect(auth.api.listApiKeys({ headers })).resolves.toMatchObject({
    apiKeys: [],
  });
});

it("invalidates the admin link even if saving the replacement projects fails", async () => {
  const { organizationId, invite, invitationId } = await team("retry");
  await fixture.client.execute({
    sql: "INSERT INTO projects (id,organization_id,name) VALUES ('picked',?,'Picked')",
    args: [organizationId],
  });
  await fixture.client.executeMultiple(`
    CREATE TRIGGER fail_pick BEFORE INSERT ON invitation_projects WHEN NEW.project_id='picked'
    BEGIN SELECT RAISE(ABORT, 'assignment unavailable'); END;
  `);
  await expect(invite(["picked"])).rejects.toThrow("assignment unavailable");
  expect(sendHostedInvitationEmail).toHaveBeenCalledTimes(1);
  await signUp("retry-recipient");
  await expect(accept(invitationId)).rejects.toMatchObject({
    body: { code: "INVITATION_NOT_FOUND" },
  });
});
