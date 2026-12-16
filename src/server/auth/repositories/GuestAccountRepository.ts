import { eq } from "drizzle-orm";
import { db } from "@/db";
import { guestAccounts, user } from "@/db/schema";
import { isGuestEmail } from "@/shared/guest-account";

// Only the original identity is retired. A historical claimant is an ordinary user.
async function isRetiredUser(userId: string) {
  const [row] = await db
    .select({ email: user.email, guestId: guestAccounts.userId })
    .from(user)
    .leftJoin(guestAccounts, eq(guestAccounts.userId, user.id))
    .where(eq(user.id, userId))
    .limit(1);
  return !row || row.guestId !== null || isGuestEmail(row.email);
}

/** Include retired guest grants in account erasure. */
async function listClaimedGuestUserIds(userId: string) {
  const rows = await db
    .select({ userId: guestAccounts.userId })
    .from(guestAccounts)
    .where(eq(guestAccounts.claimedByUserId, userId));
  return rows.map((row) => row.userId);
}

export const GuestAccountRepository = {
  isRetiredUser,
  listClaimedGuestUserIds,
} as const;
