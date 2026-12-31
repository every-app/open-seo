import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { expireCookie } from "better-auth/cookies";
import { signJWT, verifyJWT } from "better-auth/crypto";
import { z } from "zod";
import {
  hasTransactionalEmail,
  sendAccountKeptEmail,
} from "@/server/email/transactional";
import { runAfterResponse } from "@/server/lib/background";
import { captureServerError, captureServerEvent } from "@/server/lib/posthog";
import {
  ACCOUNT_DELETION_ANALYTICS_ID,
  type keepAccountResultSchema,
} from "@/shared/account-deletion";
import { AccountDeletionRepository } from "./AccountDeletionRepository";
import { cancelDeletionRequest } from "./cancelDeletionRequest";

// A sign-in refused because the account waits to be deleted has already
// proved who it is, so it leaves a short-lived cookie that can do one thing:
// cancel that exact deletion request. A cookie, because a refused Google or
// ChatGPT sign-in comes back as a redirect, and a token in its URL would end
// up in browser history and logs.

const COOKIE_NAME = "keep_account";
const COOKIE_MAX_AGE_SECONDS = 10 * 60;

const refusedSignInSchema = z.object({
  userId: z.string(),
  requestedAt: z.string(),
});

export async function rememberRefusedSignIn(
  ctx: GenericEndpointContext,
  refused: z.infer<typeof refusedSignInSchema>,
) {
  const cookie = ctx.context.createAuthCookie(COOKIE_NAME, {
    maxAge: COOKIE_MAX_AGE_SECONDS,
  });
  ctx.setCookie(
    cookie.name,
    // Expires by itself too: a browser's max-age is only a request.
    await signJWT(refused, ctx.context.secret, COOKIE_MAX_AGE_SECONDS),
    cookie.attributes,
  );
}

/**
 * The "Keep my account" button on the sign-in and auth-error pages. A Better
 * Auth endpoint, not a server function: those need a session, and this person
 * can't have one. POST, so Better Auth's origin check applies.
 */
export function keepAccountPlugin() {
  return {
    id: "keep-account",
    endpoints: {
      keepAccount: createAuthEndpoint(
        "/keep-account",
        { method: "POST" },
        async (ctx) => {
          const answer = (
            outcome: z.infer<typeof keepAccountResultSchema>["outcome"],
          ) => ctx.json({ outcome });
          const cookie = ctx.context.createAuthCookie(COOKIE_NAME);
          const refused = refusedSignInSchema.safeParse(
            await verifyJWT(
              ctx.getCookie(cookie.name) ?? "",
              ctx.context.secret,
            ),
          );
          // The email can be switched off after a sign-in left its cookie.
          if (!refused.success || !hasTransactionalEmail()) {
            return answer("signed_out");
          }

          const { userId } = refused.data;
          const kept = await cancelDeletionRequest(refused.data);
          expireCookie(ctx, cookie);
          if (!kept && (await AccountDeletionRepository.getRequest(userId))) {
            return answer("too_late");
          }
          // Read last: an erased account has no request either.
          const user = await AccountDeletionRepository.getUser(userId);
          if (!user) return answer("too_late");
          // An earlier click kept it, but its answer never reached the page.
          if (!kept) return answer("kept");

          // The account is already kept; a failed email must not undo that.
          await runAfterResponse(
            sendAccountKeptEmail(user.email).catch(async (error: unknown) => {
              console.error("account-deletion: kept email failed", error);
              await captureServerError(error, {
                source: "account_deletion_email",
              });
            }),
          );
          await runAfterResponse(
            captureServerEvent({
              distinctId: ACCOUNT_DELETION_ANALYTICS_ID,
              event: "account_deletion:kept",
              organizationId: null,
            }),
          );
          return answer("kept");
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
