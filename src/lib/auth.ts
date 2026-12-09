/* eslint-disable max-lines -- the one Better Auth configuration: every hook and plugin lives here */
import { env, waitUntil } from "cloudflare:workers";
import { betterAuth } from "better-auth";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { captcha } from "better-auth/plugins";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { assertSignUpEmailAccepted } from "@/server/auth/disposable-email";
import * as d1Schema from "@/db/d1/schema";
import { d1Db } from "@/db/d1/client";
import { pgDb } from "@/db/pg/client";
import * as pgSchema from "@/db/pg/schema";
import { getDatabaseProvider } from "@/db/provider";
import { z } from "zod";
import { CURRENT_TERMS_VERSION } from "@/shared/terms";
import { getAuthMode, isHostedAuthMode, usesBetterAuth } from "@/lib/auth-mode";
import { createApiKeyPlugin } from "@/lib/auth-api-key";
import { getActiveOrganizationId } from "@/lib/auth-session";
import {
  hasSelfHostedEmail,
  sendSelfHostedPasswordResetEmail,
} from "@/server/email/self-hosted-mail";
import { createBaseAuthConfig } from "@/lib/auth-config";
import {
  getHostedTurnstileSecretKey,
  hasHostedTurnstileConfig,
} from "@/lib/auth-turnstile";
import { resolveSignInHostedOrganization } from "@/server/auth/default-hosted-organization";
import { onInvitationAccepted } from "@/server/auth/invited-member";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { GoogleAccountService } from "@/server/features/google/GoogleAccountService";
import { assertStandaloneSignUpOpen } from "@/server/standalone/sign-up";
import {
  assertChatGptSignInOffered,
  assertChatGptSignUpEmailVerified,
  chatGptSignInPlugins,
} from "@/server/auth/chatgpt-sign-in";
import { stripeProjectsLoginPlugin } from "@/server/stripe-projects/login-plugin";
import { captureDubReferralSignup } from "@/server/referrals/dub";
import {
  captureMetaSetupStep,
  captureMetaSignup,
  MetaSetupEvent,
} from "@/server/referrals/meta";
import {
  captureSignUpCompleted,
  saveSignUpSource,
} from "@/server/auth/sign-up-analytics";
import {
  productUpdatesOnByDefault,
  requestPrivacyChoices,
} from "@/shared/privacy-choices";
import { markMcpConnected } from "@/server/features/activation/mcpActivation";
import { assertNotScheduledForDeletion } from "@/server/account-deletion/signInBlock";
import { claimGuestFromCookie } from "@/server/auth/guest-accounts";
import { RETURNING_BROWSER_COOKIE } from "@/server/auth/guest-cookies";
import { isGuestEmail } from "@/shared/guest-account";
import { runAfterResponse } from "@/server/lib/background";
import {
  sendHostedPasswordResetEmail,
  sendHostedVerificationEmail,
  upsertHostedSignupContact,
} from "@/server/email/loops";

const hostedBaseUrlSchema = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value);
    return (
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    );
  }, "BETTER_AUTH_URL must use https or a loopback host");

const createdApiKeySchema = z.object({
  referenceId: z.string(),
  // Bound by the api-key/create before hook.
  metadata: z.looseObject({ organizationId: z.string().min(1) }),
});

// The member row /organization/leave returns once it has been deleted.
const leftMemberSchema = z.object({
  userId: z.string().min(1),
  organizationId: z.string().min(1),
});

function createAuth() {
  // Modes with their own accounts need the real configured URL (cookies,
  // callbacks, /api/auth routes all use it). The other self-hosted modes only
  // build this instance to mint/refresh Search Console tokens, which never
  // read baseURL — so a placeholder is fine there.
  const baseUrl = usesBetterAuth(env.AUTH_MODE)
    ? getHostedBaseUrl()
    : "http://localhost";
  // Password mode (self-hosted accounts: the Docker standalone edition and the
  // Cloudflare self-host) never verifies an address by email: accounts come
  // from the first visit, invitation links, or the operator's commands
  // (src/server/standalone/admin.ts). A Docker install with an SMTP server
  // still emails invitations and password resets.
  const standalone = getAuthMode(env.AUTH_MODE) === "password";
  const bypassEmail =
    standalone || Reflect.get(env, "BYPASS_EMAIL_VERIFICATION") === "true";
  const baseAuthConfig = createBaseAuthConfig(
    usesBetterAuth(env.AUTH_MODE)
      ? {
          organization: {
            // No sendInvitationEmail here on purpose: better-auth swallows a
            // throw from that callback, so a failed send would still read as
            // "sent" in the UI. The invite email is sent (and rate limited)
            // by the sendTeamInvitation server function instead, which fails
            // the call visibly. Side effect worth knowing: hitting the raw
            // /api/auth/organization/invite-member endpoint creates a pending
            // invitation but emails nobody.
            organizationHooks: {
              // The invite UI offers "admin" (every project) or "member"
              // (picked projects), but the endpoint accepts any role string;
              // enforce server-side. This also keeps an owner from minting a
              // second owner and leaving — the path that would re-mint a
              // fresh org + free-plan grant at next sign-in.
              beforeCreateInvitation: async ({ invitation }) => {
                if (
                  invitation.role !== "admin" &&
                  invitation.role !== "member"
                ) {
                  throw new APIError("BAD_REQUEST", {
                    message:
                      "Teammates can only be invited as admins or members.",
                  });
                }
              },
              beforeAcceptInvitation: async ({ invitation, user }) => {
                const existing = await AuthRepository.getMembership(
                  user.id,
                  invitation.organizationId,
                );
                if (existing) {
                  throw new APIError("BAD_REQUEST", {
                    message: "You are already a member of this organization.",
                  });
                }
              },
              // Roles change only through the setMemberAccess and
              // transferOwnership server functions, never this raw endpoint:
              // an admin/member switch must also replace the member's picked
              // projects, and a second owner is a billing-escalation path
              // (and, if the first owner then leaves, a fresh-org /
              // free-grant loop at next sign-in).
              beforeUpdateMemberRole: async () => {
                throw new APIError("BAD_REQUEST", {
                  message:
                    "Change a teammate's access or transfer ownership in organization settings.",
                });
              },
              // Before, not after: a failed disconnect then fails the removal,
              // which the admin can retry, instead of leaving a removed
              // member's Google grant serving the organization. Leaving on
              // one's own skips these hooks; the after hook below covers it.
              beforeRemoveMember: async ({ member: removedMember }) => {
                await GoogleAccountService.disconnectMember(
                  removedMember.userId,
                  removedMember.organizationId,
                );
              },
              afterAcceptInvitation: async ({
                invitation: acceptedInvitation,
                member: acceptedMember,
              }) => {
                await onInvitationAccepted({
                  invitationId: acceptedInvitation.id,
                  memberId: acceptedMember.id,
                  userId: acceptedMember.userId,
                  organizationId: acceptedMember.organizationId,
                });
              },
            },
          },
        }
      : undefined,
  );

  // Turnstile captcha on signup — hosted only. Enforcement is driven by the
  // server-side secret alone so a client build/runtime site-key mismatch cannot
  // silently omit the Better Auth captcha plugin. Hosted deployments that expose
  // the client widget without the matching server secret fail configuration
  // checks instead of presenting a bypassable captcha.
  const turnstileSecretKey = getHostedTurnstileSecretKey(env);

  const database =
    getDatabaseProvider() === "postgres"
      ? drizzleAdapter(pgDb, {
          provider: "pg",
          schema: pgSchema,
        })
      : drizzleAdapter(d1Db, {
          provider: "sqlite",
          schema: d1Schema,
        });

  const auth = betterAuth({
    baseURL: baseUrl,
    secret: getHostedSecret(),
    logger: {
      log: (level, message, ...args: unknown[]) => {
        // The api-key plugin logs every verification failure at error level — a
        // stale key or a throttled caller included. The /mcp handler already logs
        // the response it returns at the right level (debug for 401, warn for 429),
        // so drop the duplicate.
        if (message.startsWith("Failed to validate API key")) return;
        // "Failed to parse state" is user/browser behavior: a replayed OAuth
        // callback URL (back button, restored tab), or a consent screen left
        // open past the state's lifetime. The request already redirects the
        // user to an error page; nothing here is on-call actionable.
        const effectiveLevel =
          level === "error" && message === "Failed to parse state"
            ? "warn"
            : level;
        // Also drops Better Auth's ISO-timestamp prefix, which makes every log
        // line fingerprint as its own error group in observability.
        console[effectiveLevel === "debug" ? "log" : effectiveLevel](
          `[better-auth] ${message}`,
          ...args,
        );
      },
    },
    ...baseAuthConfig,
    // Standalone reads every session from the database so an operator
    // password reset revokes it at once; hosted keeps the signed-cookie cache
    // (see auth-options.ts for the trade-off).
    session: standalone
      ? { ...baseAuthConfig.session, cookieCache: { enabled: false } }
      : baseAuthConfig.session,
    // Better Auth turns its rate limiter on only when NODE_ENV is
    // "production", which the standalone runtime does not set, so password
    // guessing against /sign-in/email was unlimited there. The memory store
    // is enough: the runtime keeps the app alive between requests.
    ...(standalone ? { rateLimit: { enabled: true } } : {}),
    advanced: {
      ...baseAuthConfig.advanced,
      // Hosted only, where every Better Auth route runs in a Workers request:
      // reset and verification emails send after the response instead of
      // holding it. Better Auth logs and swallows a failed send either way.
      // Waiting on the send also made /request-password-reset answer
      // measurably slower for an existing account than for an unknown email.
      ...(isHostedAuthMode(env.AUTH_MODE)
        ? { backgroundTasks: { handler: waitUntil } }
        : {}),
    },
    emailAndPassword: {
      ...baseAuthConfig.emailAndPassword,
      requireEmailVerification: !bypassEmail,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      // Standalone: the operator's create-user call must not mint a session
      // for anyone. Reset links are emailed only when the Docker operator
      // connected an SMTP server; otherwise the operator resets passwords.
      ...(standalone
        ? {
            autoSignIn: false,
            ...(hasSelfHostedEmail()
              ? {
                  sendResetPassword: async ({ user, url }) => {
                    await sendSelfHostedPasswordResetEmail({
                      email: user.email,
                      resetUrl: url,
                    });
                  },
                }
              : {}),
          }
        : {
            sendResetPassword: async ({ user, url }) => {
              await sendHostedPasswordResetEmail({
                email: user.email,
                resetUrl: url,
              });
            },
          }),
    },
    emailVerification: bypassEmail
      ? undefined
      : {
          sendOnSignUp: true,
          autoSignInAfterVerification: true,
          sendVerificationEmail: async ({ user, url }) => {
            await sendHostedVerificationEmail({
              email: user.email,
              confirmationUrl: url,
            });
          },
        },
    socialProviders: getSocialProviders(),
    // Where Google and ChatGPT sign-in failures land (canceled consent screen,
    // replayed callback URLs). Without this the default /api/auth/error page 302s to
    // `/?error=...` and the dashboard silently discards the code. Self-hosted
    // never serves social sign-in, so the placeholder baseUrl there is
    // harmless.
    onAPIError: { errorURL: `${baseUrl}/auth-error` },
    trustedOrigins: getTrustedOrigins(baseUrl),
    database,
    plugins: [
      ...baseAuthConfig.plugins,
      ...(usesBetterAuth(env.AUTH_MODE) ? [createApiKeyPlugin()] : []),
      ...(isHostedAuthMode(env.AUTH_MODE) ? chatGptSignInPlugins(env) : []),
      ...(isHostedAuthMode(env.AUTH_MODE) ? [stripeProjectsLoginPlugin()] : []),
      ...(turnstileSecretKey
        ? [
            captcha({
              provider: "cloudflare-turnstile",
              secretKey: turnstileSecretKey,
              endpoints: ["/sign-up/email"],
            }),
          ]
        : []),
      tanstackStartCookies(),
    ],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Standalone closes registration (src/server/standalone/sign-up.ts).
        if (standalone && ctx.path === "/sign-up/email")
          return assertStandaloneSignUpOpen(ctx.headers, ctx.body);

        await assertChatGptSignInOffered(env, ctx);

        // Binds a new MCP API key to the organization the session is working
        // in, server-side: the /mcp handler reads metadata.organizationId and
        // bills/authorizes that org for the key's lifetime. The session's
        // active org is only a hint; the member row is the authorization fact.
        // Throwing here means an unbound key can never be minted through the
        // HTTP endpoint. Better Auth merges the returned body over the
        // request's, so an organizationId the client sends loses to this one.
        // The owner can still rewrite metadata through /api-key/update, which
        // gains nothing: a key pointed at an org they are not in fails the
        // membership check on its next /mcp call, and one pointed at an org
        // they are in is no different from a key created there.
        // Marked when the user creates an MCP API key, the API-key counterpart
        // of OAuth's authorize step. Not on each /mcp request: isolates share
        // no memory, so every one would re-send it and hit Loops' team-wide
        // rate limit.
        if (ctx.path !== "/api-key/create") return;
        // A server-side auth.api.createApiKey call (no request, no headers) is
        // trusted code that names the user and stamps metadata itself: the
        // Stripe Projects provider (server/stripe-projects/service.ts). The
        // plugin uses the same test to tell server calls apart, and refuses a
        // client-supplied userId on any call that has a request.
        if (!ctx.request && !ctx.headers) return;
        // Minting a credential must see the stored session, not the cookie
        // cache: a cookie from a session revoked minutes ago must not mint a
        // key that outlives the revocation. The plugin reuses this lookup.
        const session = await getSessionFromCtx(ctx, {
          disableCookieCache: true,
        });
        if (!session) throw new APIError("UNAUTHORIZED");
        const organizationId = getActiveOrganizationId(session);
        const membership = organizationId
          ? await AuthRepository.getMembership(session.user.id, organizationId)
          : null;
        if (!organizationId || !membership) {
          throw new APIError("FORBIDDEN", {
            message: "Select an organization before creating an API key.",
          });
        }
        return { context: { body: { metadata: { organizationId } } } };
      }),
      after: createAuthMiddleware(async (ctx) => {
        // Remember that this browser has signed in to a real account, so a
        // lapsed session later gets the sign-in page instead of a guest
        // (checkGuestEligibility).
        const newSession = ctx.context.newSession;
        if (newSession && !isGuestEmail(newSession.user.email)) {
          ctx.setCookie(RETURNING_BROWSER_COOKIE, "1", {
            path: "/",
            maxAge: 400 * 24 * 60 * 60,
            httpOnly: true,
            secure: true,
            sameSite: "lax",
          });
        }
        if (ctx.path === "/organization/leave") {
          const left = leftMemberSchema.safeParse(ctx.context.returned);
          if (left.success)
            await GoogleAccountService.disconnectMember(
              left.data.userId,
              left.data.organizationId,
            );
          return;
        }
        // Marked when the user creates an MCP API key, the API-key counterpart
        // of OAuth's authorize step. Not on each /mcp request: isolates share
        // no memory, so every one would re-send it and hit Loops' team-wide
        // rate limit.
        if (ctx.path !== "/api-key/create") return;
        const created = createdApiKeySchema.safeParse(ctx.context.returned);
        if (!created.success) return;
        const { referenceId, metadata } = created.data;
        const user = await AuthRepository.getHostedUser(referenceId);
        if (!user) return;
        await markMcpConnected({
          userId: user.id,
          userEmail: user.email,
          organizationId: metadata.organizationId,
        });
        await captureMetaSetupStep(
          MetaSetupEvent.AgentConnected,
          metadata.organizationId,
          ctx.request,
        );
      }),
    },
    databaseHooks: {
      user: {
        create: {
          // Hosted only: keep cheap mass-signups off the free plan by rejecting
          // throwaway-inbox domains before the user row is created. Self-hosted
          // has no shared credit pool to protect, so it's left untouched.
          before: async (user, ctx) => {
            if (!isHostedAuthMode(env.AUTH_MODE)) {
              return { data: user };
            }
            await assertSignUpEmailAccepted(user.email, ctx?.path);
            assertChatGptSignUpEmailVerified(user, ctx?.path);
            // Start new accounts with the analytics choice that applies to
            // this browser, so server-side analytics doesn't run for a
            // visitor who hasn't opted in where opt-in is required.
            const choices = requestPrivacyChoices(ctx?.request);
            const now = new Date();
            // Every hosted signup path (email form, Google or ChatGPT on the
            // sign-up or sign-in page) shows the Terms clickwrap next to its
            // button.
            return {
              data: {
                ...user,
                analyticsOptedOut: !choices.analytics,
                productUpdatesOptIn: productUpdatesOnByDefault(
                  ctx?.request?.headers.get("cf-ipcountry"),
                ),
                productUpdatesChangedAt: now,
                termsAcceptedVersion: CURRENT_TERMS_VERSION,
                termsAcceptedAt: now,
              },
            };
          },
          after: async (user, ctx) => {
            if (isHostedAuthMode(env.AUTH_MODE)) {
              // Contact upserts can't race the onboarding drip's later ones.
              await runAfterResponse(syncHostedSignupContact(user));
              // Partner attribution is a referral choice: an older dub_id
              // cookie must not credit a partner without it.
              if (requestPrivacyChoices(ctx?.request).referrals) {
                await captureDubReferralSignup(user.id, ctx?.request);
              }
              // Sent only if the separate advertising (Meta) choice allows it.
              await captureMetaSignup(user.id, ctx?.request);
              await saveSignUpSource(user.id, ctx).catch((error) =>
                console.error("sign-up source save failed", error),
              );
              await captureSignUpCompleted(user, ctx).catch((error) =>
                console.error("sign-up analytics failed", error),
              );
            }
          },
        },
      },
      session: {
        create: {
          before: async (session, ctx) => {
            // Runs on every sign-in (each sign-in mints a session row). Refuses
            // an account waiting to be deleted, claims the guest account an
            // agent connected as in this browser (its org then counts as a
            // membership below), then resolves the active org:
            // last-active org while still a member → most recently joined → a
            // new default one — except a membership-less user with a pending
            // invitation gets none (null active org), so accepting leaves them
            // in exactly the inviter's org. createOrganization is injected so
            // the helper needn't import auth.ts and create a cycle.
            await assertNotScheduledForDeletion(session.userId);
            await claimGuestFromCookie(
              ctx?.request?.headers ?? ctx?.headers,
              session.userId,
            );
            const resolved = await resolveSignInHostedOrganization(
              session.userId,
              (body) => auth.api.createOrganization({ body }),
            );

            return {
              data: {
                ...session,
                activeOrganizationId: resolved?.organizationId ?? null,
              },
            };
          },
        },
      },
    },
  });

  return auth;
}

let authInstance: ReturnType<typeof createAuth> | null = null;

async function syncHostedSignupContact(user: {
  id: string;
  email: string;
  name?: string | null;
  productUpdatesOptIn?: unknown;
}) {
  try {
    await upsertHostedSignupContact({
      userId: user.id,
      email: user.email,
      name: user.name,
      productUpdates: user.productUpdatesOptIn === true,
    });
  } catch (error) {
    console.error("Failed to sync Loops profile after user creation:", {
      userId: user.id,
      email: user.email,
      error,
    });
  }
}

function getTrustedOrigins(baseUrl: string) {
  const trustedOrigins = [baseUrl];

  if (process.env.NODE_ENV !== "production") {
    trustedOrigins.push(
      "http://open-seo.localhost:1355",
      "http://*.open-seo.localhost:1355",
      "https://open-seo.localhost:1355",
      "https://*.open-seo.localhost:1355",
    );
  }

  return trustedOrigins;
}

export function getHostedBaseUrl() {
  const baseUrl = env.BETTER_AUTH_URL?.trim();

  if (!baseUrl) {
    throw new Error("BETTER_AUTH_URL is required in hosted and password modes");
  }

  return hostedBaseUrlSchema.parse(baseUrl);
}

// Required in hosted mode, and in self-hosted mode when Search Console is
// enabled (it keys the OAuth-token encryption and is needed to build the auth
// instance that mints/refreshes Search Console tokens).
function getHostedSecret() {
  const secret = env.BETTER_AUTH_SECRET?.trim();

  if (!secret) {
    throw new Error("BETTER_AUTH_SECRET is required");
  }

  if (secret.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be at least 32 characters");
  }

  return secret;
}

function getSocialProviders() {
  // Google social login is hosted-only. Self-hosted builds the auth instance
  // for sessions and for the token-encryption secret that Search Console /
  // Analytics grants use (googleOAuth.ts) — so it must NOT require the
  // social-login config here, otherwise getAuth() construction would be coupled
  // to Google creds rather than just BETTER_AUTH_SECRET.
  if (!isHostedAuthMode(env.AUTH_MODE)) {
    return {};
  }

  return {
    google: getGoogleSocialProviderConfig(),
  };
}

function getGoogleSocialProviderConfig() {
  const googleClientId = env.GOOGLE_CLIENT_ID?.trim();
  const googleClientSecret = env.GOOGLE_CLIENT_SECRET?.trim();

  if (!googleClientId) {
    throw new Error("GOOGLE_CLIENT_ID is required in hosted mode");
  }

  if (!googleClientSecret) {
    throw new Error("GOOGLE_CLIENT_SECRET is required in hosted mode");
  }

  return {
    clientId: googleClientId,
    clientSecret: googleClientSecret,
    mapProfileToUser: (profile: { name?: string }) => ({
      name: profile.name,
    }),
  };
}

function hasHostedAuthEmailConfig() {
  const loopsVars = [
    "LOOPS_API_KEY",
    "LOOPS_TRANSACTIONAL_VERIFY_EMAIL_ID",
    "LOOPS_TRANSACTIONAL_RESET_PASSWORD_ID",
  ];

  return loopsVars.every((name) => {
    const value: unknown = Reflect.get(env, name);
    return typeof value === "string" && value.trim() !== "";
  });
}

// Whether this deployment can serve its own accounts. Standalone needs only
// the URL and the secret; hosted also needs Google sign-in, Turnstile, and
// (unless bypassed) the transactional email templates.
export function hasBetterAuthConfig() {
  try {
    getHostedBaseUrl();
    getHostedSecret();
    if (getAuthMode(env.AUTH_MODE) === "password") return true;
    getGoogleSocialProviderConfig();
    return (
      hasHostedTurnstileConfig(env) &&
      (Reflect.get(env, "BYPASS_EMAIL_VERIFICATION") === "true" ||
        hasHostedAuthEmailConfig())
    );
  } catch {
    return false;
  }
}

export function getAuth() {
  if (authInstance) {
    return authInstance;
  }

  authInstance = createAuth();

  return authInstance;
}
