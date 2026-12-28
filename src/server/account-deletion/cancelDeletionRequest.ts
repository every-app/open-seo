import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { accountDeletionRequests } from "@/db/schema";
import { DELETION_DELAY_MS } from "@/shared/account-deletion";

const HOUR_MS = 60 * 60 * 1000;

/**
 * Keeps an account by deleting its request, and says whether it did. Both
 * dates must be over an hour away from the erasure, so this never races the
 * cron. A failed erasure moves `deleteAfter` but not `requestedAt`: part of
 * that account is already gone, so it can't be kept.
 */
export async function cancelDeletionRequest(input: {
  userId: string;
  requestedAt: string;
}) {
  const erasedFrom = Date.now() + HOUR_MS;
  const rows = await db
    .delete(accountDeletionRequests)
    .where(
      and(
        eq(accountDeletionRequests.userId, input.userId),
        eq(accountDeletionRequests.requestedAt, input.requestedAt),
        gt(
          accountDeletionRequests.deleteAfter,
          new Date(erasedFrom).toISOString(),
        ),
        gt(
          accountDeletionRequests.requestedAt,
          new Date(erasedFrom - DELETION_DELAY_MS).toISOString(),
        ),
      ),
    )
    .returning({ userId: accountDeletionRequests.userId });
  return rows.length > 0;
}
