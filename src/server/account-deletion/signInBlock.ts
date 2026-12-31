import { env } from "cloudflare:workers";
import type { GenericEndpointContext } from "better-auth";
import { APIError } from "better-auth/api";
import { isHostedAuthMode } from "@/lib/auth-mode";
import { hasTransactionalEmail } from "@/server/email/transactional";
import {
  ACCOUNT_DELETION_KEEPABLE_ERROR,
  ACCOUNT_DELETION_SCHEDULED_ERROR,
  formatDeletionDate,
} from "@/shared/account-deletion";
import { AccountDeletionRepository } from "./AccountDeletionRepository";
import { rememberRefusedSignIn } from "./keepAccountPlugin";

/**
 * Refuses a sign-in while the account waits to be deleted and, where "Keep my
 * account" is on, leaves the cookie it needs. Kept apart from the service,
 * which imports the auth instance that calls this. 400, not 403: the sign-in
 * page reads a 403 as an unverified email.
 */
export async function assertNotScheduledForDeletion(
  userId: string,
  ctx: GenericEndpointContext | null,
) {
  if (!isHostedAuthMode(env.AUTH_MODE)) return;
  const request = await AccountDeletionRepository.getRequest(userId);
  if (!request) return;
  const deletionDate = formatDeletionDate(request.deleteAfter);
  if (ctx && hasTransactionalEmail()) {
    await rememberRefusedSignIn(ctx, {
      userId,
      requestedAt: request.requestedAt,
    });
    throw new APIError("BAD_REQUEST", {
      code: ACCOUNT_DELETION_KEEPABLE_ERROR,
      message: `You asked us to delete this account. It will be deleted on ${deletionDate}.`,
    });
  }
  throw new APIError("BAD_REQUEST", {
    code: ACCOUNT_DELETION_SCHEDULED_ERROR,
    message: `This account is scheduled for deletion on ${deletionDate}. To keep it, email support@openseo.so before then.`,
  });
}
