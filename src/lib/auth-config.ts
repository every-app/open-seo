import { APIError } from "better-auth/api";
import { lastLoginMethod, organization } from "better-auth/plugins";
import { baseAuthOptions, userNameSchema } from "@/lib/auth-options";
import { orgAccessControl, orgRoles } from "@/lib/org-permissions";

type OrganizationOptions = NonNullable<Parameters<typeof organization>[0]>;

const INVITATION_EXPIRES_IN_SECONDS = 60 * 60 * 24 * 7;

export const lastLoginMethodPlugin = lastLoginMethod({
  maxAge: 90 * 24 * 60 * 60,
  // Hosted email signup starts a session only once the link is opened.
  // Replace any earlier social sign-in hint at that point.
  customResolveMethod: ({ path }) =>
    path === "/verify-email" ? "email" : null,
});

export function createBaseAuthConfig(options?: {
  organization?: Pick<OrganizationOptions, "organizationHooks">;
}) {
  return {
    ...baseAuthOptions,
    databaseHooks: {
      user: {
        update: {
          // Better Auth's /update-user takes any value as the name.
          before: async ({ name }: { name?: unknown }) => {
            if (name === undefined) return;
            const parsed = userNameSchema.safeParse(name);
            if (!parsed.success) {
              throw new APIError("BAD_REQUEST", {
                message: parsed.error.issues[0]?.message,
              });
            }
            return { data: { name: parsed.data } };
          },
        },
      },
    },
    // These list invitations, with the ids that accept them, to any member or
    // to anyone signed in with an invited address. Where sign-up doesn't
    // verify the email (password mode), a member could sign up as an invitee
    // and accept an admin invitation. The team tab reads invitations through
    // getTeam, which shows them only to members who can invite; server-side
    // auth.api calls don't go through these routes.
    disabledPaths: [
      "/organization/get-full-organization",
      "/organization/list-invitations",
      "/organization/list-user-invitations",
    ],
    advanced: {
      ipAddress: {
        // On Cloudflare Workers the client IP arrives in CF-Connecting-IP;
        // x-forwarded-for (better-auth's default) is absent, so without this
        // getIp() returns null and rate limiting is silently skipped on every
        // /api/auth endpoint. Header lookup is case-insensitive. The
        // standalone Docker edition's Nginx strips CF-Connecting-IP and sets
        // X-Real-IP instead (deploy/standalone/nginx.conf).
        ipAddressHeaders: ["cf-connecting-ip", "x-real-ip"],
      },
      // Better Auth writes the OAuth state verification row with a 10-minute
      // expiry but sets the matching signed cookie with maxAge 300, and checks
      // the cookie before the row's expiresAt — so the intended 10-minute
      // window is unreachable. A user who takes more than 5 minutes on
      // Google's sign-in screens returns with a live verification row and a
      // dead cookie and fails with "State mismatch". The row's expiresAt still
      // enforces the real 10-minute window and the state stays single-use.
      cookies: { state: { attributes: { maxAge: 600 } } },
    },
    account: {
      // Encrypt OAuth access/refresh tokens at rest. Covers the google
      // social-login tokens and the Search Console / Analytics grants written
      // by googleOAuth.ts; the key derives from BETTER_AUTH_SECRET.
      encryptOAuthTokens: true,
      accountLinking: {
        // Preserve linking a Google sign-in account whose email differs from
        // the current user's email. Data grants use a separate OAuth flow.
        allowDifferentEmails: true,
      },
    },
    plugins: [
      // Block user-initiated org creation: each org is its own Autumn customer
      // with its own onboarding-plan credit grant, so an authenticated user
      // hitting POST /api/auth/organization/create could mint unlimited fresh
      // grants. The app gives every user exactly one workspace, created
      // server-side at signup via `auth.api.createOrganization({ body: { userId }})`
      // — that's a "system action" (no session + userId in body) which better-auth
      // exempts from this flag, so the bootstrap keeps working.
      organization({
        allowUserToCreateOrganization: false,
        ac: orgAccessControl,
        roles: orgRoles,
        // No self-serve delete: it would cascade projects/members/activation
        // state, strand the org's Autumn customer, and (with the signup
        // bootstrap re-minting a fresh org + free grant on next login) act as
        // a credit-farming loop. Deletion stays a support action.
        disableOrganizationDeletion: true,
        invitationExpiresIn: INVITATION_EXPIRES_IN_SECONDS,
        // Replace the old link and its grants when an invite is sent again.
        cancelPendingInvitationsOnReInvite: true,
        // DB-backed bound on outstanding pending invitations per org — the
        // only rate control that actually holds on Workers (in-memory rate
        // limiting is per-isolate).
        invitationLimit: 20,
        organizationHooks: {
          ...options?.organization?.organizationHooks,
          // The unique default slug ties a workspace to its founder even
          // after transferring ownership. Only the display name is editable.
          beforeUpdateOrganization: async ({ organization: changes }) => {
            if (changes.slug !== undefined) {
              throw new APIError("BAD_REQUEST", {
                message: "The workspace identifier cannot be changed.",
              });
            }
          },
        },
      }),
    ],
  };
}
