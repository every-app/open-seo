import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { expect, it } from "vitest";
import { createBaseAuthConfig, lastLoginMethodPlugin } from "./auth-config";

const auth = betterAuth({
  ...createBaseAuthConfig(),
  baseURL: "http://localhost",
  secret: "x".repeat(32),
  database: memoryAdapter({
    user: [],
    session: [],
    account: [],
    verification: [],
    organization: [],
    member: [],
    invitation: [],
  }),
});

const get = (path: string) =>
  auth.handler(new Request(`http://localhost/api/auth${path}`));

it("replaces the last social sign-in when email verification signs the user in", async () => {
  let token = "";
  const hosted = betterAuth({
    baseURL: "http://localhost",
    secret: "x".repeat(32),
    database: memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: [],
    }),
    plugins: [lastLoginMethodPlugin],
    emailAndPassword: { enabled: true, requireEmailVerification: true },
    emailVerification: {
      autoSignInAfterVerification: true,
      sendVerificationEmail: async (message) => {
        token = message.token;
      },
    },
  });
  await hosted.api.signUpEmail({
    body: { name: "Ada", email: "ada@example.com", password: "test-password" },
  });
  const { headers } = await hosted.api.verifyEmail({
    query: { token },
    headers: new Headers({
      cookie: "better-auth.last_used_login_method=google",
    }),
    returnHeaders: true,
  });
  expect(headers.getSetCookie()).toContainEqual(
    expect.stringContaining("better-auth.last_used_login_method=email;"),
  );
});

it("hides the raw invitation and membership lists", async () => {
  for (const path of [
    "/organization/get-full-organization",
    "/organization/list-members",
    "/organization/list-invitations",
    "/organization/list-user-invitations",
  ]) {
    expect((await get(path)).status, path).toBe(404);
  }
  // An unauthenticated request to a route that stays on is refused, not missing.
  expect((await get("/organization/get-active-member")).status).not.toBe(404);
});

async function signIn(name: string) {
  const { headers: result, response } = await auth.api.signUpEmail({
    body: { name, email: name + "@example.com", password: "test-password" },
    returnHeaders: true,
  });
  const headers = new Headers({
    cookie: result
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; "),
  });
  return { headers, userId: response.user.id };
}

async function createTeam(slug: string) {
  const { userId, headers } = await signIn(slug);
  const org = await auth.api.createOrganization({
    body: { userId, name: "Team", slug },
  });
  if (!org) throw new Error("Missing organization");
  const organizationId = org.id;
  const invite = (role: "member" | "admin") =>
    auth.api.createInvitation({
      headers,
      body: { email: "new@example.com", organizationId, role },
    });
  return { headers, organizationId, invite };
}

it("replaces a pending invitation when the new one grants fewer projects", async () => {
  const { headers, organizationId, invite } = await createTeam("renew");
  const first = await invite("admin");
  const second = await invite("member");
  expect(second.id).not.toBe(first.id);
  expect(second.role).toBe("member");
  const invitations = await auth.api.listInvitations({
    headers,
    query: { organizationId },
  });
  expect(invitations).toContainEqual(
    expect.objectContaining({ id: first.id, status: "canceled" }),
  );
});

it("keeps cancellation limited to invitation managers", async () => {
  const owner = await createTeam("cancel");
  const member = await signIn("teammate");
  await auth.api.addMember({
    body: {
      userId: member.userId,
      organizationId: owner.organizationId,
      role: "member",
    },
  });
  const { id: invitationId } = await owner.invite("member");
  const cancel = (headers: Headers) =>
    auth.api.cancelInvitation({
      headers,
      body: { invitationId },
      asResponse: true,
    });
  expect((await cancel(member.headers)).status).toBe(403);
  expect((await cancel(owner.headers)).status).toBe(200);
});

it("trims a new user name and refuses one that isn't usable", async () => {
  const { headers } = await signIn("rename");
  const rename = (name: string) =>
    auth.api.updateUser({ headers, body: { name }, asResponse: true });
  expect((await rename("  New Name ")).status).toBe(200);
  for (const name of ["   ", "x".repeat(121)]) {
    expect((await rename(name)).status, name).toBe(400);
  }
  const session = await auth.api.getSession({
    headers,
    query: { disableCookieCache: true },
  });
  expect(session?.user.name).toBe("New Name");
});
