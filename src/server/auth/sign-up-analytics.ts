import { waitUntil } from "cloudflare:workers";
import { getOAuthState } from "better-auth/api";
import { parse } from "tldts";
import { z } from "zod";
import { OAUTH_AUTHORIZE_PATH } from "@/lib/auth-redirect";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { captureServerEvent } from "@/server/lib/posthog";
import { allowsConversions, requiresOptIn } from "@/shared/privacy-choices";
import { campaignSchema, signupSourceSchema } from "@/shared/signup-source";

const signupContextSchema = z.object({
  callbackURL: z.string().optional(),
  newUserURL: z.string().optional(),
  signupSource: signupSourceSchema.optional().catch(undefined),
});

type SignUpContext =
  | {
      path?: string;
      body?: unknown;
      headers?: Headers;
      request?: Request;
    }
  | null
  | undefined;

/**
 * `auth:sign_up_completed`, sent once the user row exists. Google and ChatGPT
 * sign-ups end in a full-page redirect, so the browser never reports them as complete.
 * `entry` separates sign-ups an MCP client's OAuth consent started (the
 * authorize URL rides along as the sign-up redirect) from app sign-ups.
 */
export async function captureSignUpCompleted(
  user: { id: string; analyticsOptedOut?: unknown },
  ctx: SignUpContext,
) {
  // Set from the visitor's privacy choices in the create hook. The new row
  // may not be visible yet to captureServerEvent's own opt-out read.
  if (user.analyticsOptedOut !== false) return;
  const method = signUpMethod(ctx);
  const { target } = await signupContext(ctx);
  waitUntil(
    captureServerEvent({
      distinctId: user.id,
      event: "auth:sign_up_completed",
      organizationId: null,
      properties: {
        method,
        entry: target?.pathname === OAUTH_AUTHORIZE_PATH ? "mcp" : "app",
        // Signed up from the marketing site's free keyword check.
        from_free_check:
          target?.pathname === "/onboarding" &&
          target.searchParams.has("domain"),
      },
    }),
  );
}

/**
 * Names the agent behind an MCP connection from where it sends the code back:
 * a web app's host (claude.ai, chatgpt.com), "localhost" for a CLI on the
 * person's computer, or a desktop app's URL scheme (cursor).
 */
function agentFromRedirectUri(redirectUri: string | null) {
  const url = redirectUri ? URL.parse(redirectUri) : null;
  if (!url) return null;
  if (url.protocol === "http:" || url.protocol === "https:") {
    return ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
      ? "localhost"
      : url.hostname.slice(0, 100);
  }
  return url.protocol.slice(0, -1).slice(0, 100);
}

function referrerDomain(host?: string) {
  if (!host) return null;
  const { domain, hostname, isIcann } = parse(host);
  return hostname === host && isIcann && domain !== "openseo.so"
    ? domain
    : null;
}

export async function saveSignUpSource(userId: string, ctx: SignUpContext) {
  const { target, source } = await signupContext(ctx);
  const fromAgent = target?.pathname === OAUTH_AUTHORIZE_PATH;
  const headers = ctx?.request?.headers;
  const allowed = allowsConversions(
    headers?.get("cookie"),
    requiresOptIn(headers?.get("cf-ipcountry")),
    headers?.get("sec-gpc") === "1",
  );
  const visit = allowed ? source : undefined;
  const tags =
    allowed && !visit && target
      ? campaignSchema.parse(Object.fromEntries(target.searchParams))
      : visit;
  await AuthRepository.saveSignupCampaign(userId, {
    entry: fromAgent ? "mcp" : "app",
    landingPage: visit?.landing_page ?? null,
    lastPage: visit?.last_page ?? null,
    referrerDomain: referrerDomain(visit?.referrer_domain),
    wasGuest: false,
    agent: fromAgent
      ? agentFromRedirectUri(target.searchParams.get("redirect_uri"))
      : null,
    utmMedium: tags?.utm_medium || null,
    utmSource: tags?.utm_source || null,
    utmCampaign: tags?.utm_campaign || null,
    utmContent: tags?.utm_content || null,
  });
}

function signUpMethod(ctx: SignUpContext) {
  if (ctx?.path === "/sign-up/email") return "email";
  // ChatGPT is the only provider on the generic OAuth callback.
  return ctx?.path === "/oauth2/callback/:providerId" ? "chatgpt" : "google";
}

// Email submits the link fields with the form. Google and ChatGPT carry
// them in the existing OAuth state, independent of the user's destination.
async function signupContext(ctx: SignUpContext) {
  const email = signUpMethod(ctx) === "email";
  const input = email ? ctx?.body : await getOAuthState().catch(() => null);
  const data = signupContextSchema.safeParse(input).data;
  return {
    source: data?.signupSource,
    target: signUpTarget((!email && data?.newUserURL) || data?.callbackURL),
  };
}

function signUpTarget(callbackURL?: string) {
  if (!callbackURL) return null;
  try {
    const url = new URL(callbackURL, "https://openseo.local");
    // Email sign-ups verify first, and carry the destination as `redirect`.
    const redirect =
      url.pathname === "/verify-email"
        ? url.searchParams.get("redirect")
        : null;
    return redirect ? new URL(redirect, url) : url;
  } catch {
    return null;
  }
}
