import { waitUntil } from "cloudflare:workers";
import { getOAuthState } from "better-auth/api";
import { z } from "zod";
import { OAUTH_AUTHORIZE_PATH } from "@/lib/auth-redirect";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { captureServerEvent } from "@/server/lib/posthog";

const emailSignUpBodySchema = z.object({ callbackURL: z.string() });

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
  const target = await signUpTarget(ctx);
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

// MCP sign-ups carry the authorize URL through the sign-in redirect.
// UTM tags survive email verification and the OAuth round trip in the same URL.
export async function saveSignUpSource(userId: string, ctx: SignUpContext) {
  const target = await signUpTarget(ctx);
  const fromAgent = target?.pathname === OAUTH_AUTHORIZE_PATH;
  // Untrusted URL input: cap what lands in the row.
  const tag = (name: string) =>
    target?.searchParams.get(name)?.slice(0, 200) || null;
  await AuthRepository.saveSignupCampaign(userId, {
    entry: fromAgent ? "mcp" : "app",
    wasGuest: false,
    agent: fromAgent
      ? agentFromRedirectUri(target.searchParams.get("redirect_uri"))
      : null,
    utmMedium: tag("utm_medium"),
    utmSource: tag("utm_source"),
    utmCampaign: tag("utm_campaign"),
    utmContent: tag("utm_content"),
  });
}

function signUpMethod(ctx: SignUpContext) {
  if (ctx?.path === "/sign-up/email") return "email";
  // ChatGPT is the only provider on the generic OAuth callback.
  return ctx?.path === "/oauth2/callback/:providerId" ? "chatgpt" : "google";
}

/** Where the new user goes after sign-up. */
async function signUpTarget(ctx: SignUpContext) {
  const callbackURL =
    signUpMethod(ctx) === "email"
      ? emailSignUpBodySchema.safeParse(ctx?.body).data?.callbackURL
      : await getOAuthState().then(
          (state) => state?.newUserURL ?? state?.callbackURL,
          () => undefined,
        );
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
