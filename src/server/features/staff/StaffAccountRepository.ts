import { and, eq, notInArray, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { account, user } from "@/db/schema";
import { GA4_OAUTH_PROVIDER_ID } from "@/shared/ga4";
import { GSC_OAUTH_PROVIDER_ID } from "@/shared/gsc";

async function getUser(where: SQL) {
  const [row] = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      createdAt: user.createdAt,
    })
    .from(user)
    .where(where)
    .limit(1);
  return row ?? null;
}

const getUserById = (id: string) => getUser(eq(user.id, id));

/** Better Auth stores emails in lower case. */
const getUserByEmail = (email: string) =>
  getUser(eq(user.email, email.toLowerCase()));

/** "credential" is an email and password. */
async function listSignInMethods(userId: string) {
  const rows = await db
    .select({ providerId: account.providerId })
    .from(account)
    .where(
      and(
        eq(account.userId, userId),
        // Connections to Google data, not ways to sign in.
        notInArray(account.providerId, [
          GSC_OAUTH_PROVIDER_ID,
          GA4_OAUTH_PROVIDER_ID,
        ]),
      ),
    );
  return rows.map(({ providerId }) => providerId);
}

export const StaffAccountRepository = {
  getUserById,
  getUserByEmail,
  listSignInMethods,
};
