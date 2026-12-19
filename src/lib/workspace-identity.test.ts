import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { expect, it } from "vitest";
import { createBaseAuthConfig } from "./auth-config";

it("keeps the founder's workspace identifier reserved across renames", async () => {
  const auth = betterAuth({
    ...createBaseAuthConfig(),
    baseURL: "http://localhost",
    secret: crypto.randomUUID(),
    database: memoryAdapter({
      user: [],
      account: [],
      session: [],
      organization: [],
      member: [],
      verification: [],
      invitation: [],
    }),
  });
  const signup = await auth.api.signUpEmail({
    body: {
      email: "owner@example.test",
      name: "Owner",
      password: crypto.randomUUID(),
    },
    returnHeaders: true,
  });
  const headers = new Headers({
    cookie: signup.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; "),
  });
  const input = {
    name: "First",
    slug: "org-stable",
    userId: signup.response.user.id,
  };
  const workspace = await auth.api.createOrganization({ body: input });
  const update = (data: { name?: string; slug?: string }) =>
    auth.api.updateOrganization({
      headers,
      body: { organizationId: workspace.id, data },
    });
  await expect(update({ name: "New name" })).resolves.toMatchObject({
    name: "New name",
    slug: input.slug,
  });
  await expect(update({ slug: "another" })).rejects.toMatchObject({
    status: "BAD_REQUEST",
  });
  await expect(
    auth.api.createOrganization({ body: input }),
  ).rejects.toMatchObject({ status: "BAD_REQUEST" });
});
