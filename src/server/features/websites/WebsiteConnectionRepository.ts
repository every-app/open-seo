import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { websiteConnections } from "@/db/schema";
import type { WebsiteProvider } from "@/shared/websites";

export type WebsiteConnection = typeof websiteConnections.$inferSelect;
export type WebsiteOwner = { userId: string; projectId: string };

const now = sql`(current_timestamp)`;

function ownedBy(owner: WebsiteOwner, provider?: WebsiteProvider) {
  return and(
    eq(websiteConnections.projectId, owner.projectId),
    eq(websiteConnections.userId, owner.userId),
    provider ? eq(websiteConnections.provider, provider) : undefined,
  );
}

function list(owner: WebsiteOwner) {
  return db
    .select()
    .from(websiteConnections)
    .where(ownedBy(owner))
    .orderBy(asc(websiteConnections.provider));
}

async function get(owner: WebsiteOwner, provider: WebsiteProvider) {
  const [row] = await db
    .select()
    .from(websiteConnections)
    .where(ownedBy(owner, provider))
    .limit(1);
  return row ?? null;
}

/** Saves a new sign-in. It may be another account, so the site is chosen again. */
async function saveSignIn(
  owner: WebsiteOwner,
  provider: WebsiteProvider,
  encryptedGrant: string,
) {
  const grant = { encryptedGrant, siteId: null, siteName: null, siteUrl: null };
  await db
    .insert(websiteConnections)
    .values({
      id: crypto.randomUUID(),
      projectId: owner.projectId,
      userId: owner.userId,
      provider,
      ...grant,
    })
    .onConflictDoUpdate({
      target: [
        websiteConnections.projectId,
        websiteConnections.userId,
        websiteConnections.provider,
      ],
      set: { ...grant, updatedAt: now },
    });
}

/**
 * Replaces the grant only while it is still the one that was read. Tokens
 * rotate, so a slower request must not overwrite or clear a newer sign-in. A
 * cleared grant is replaced too: of two requests refreshing at once, the
 * refused one can clear it before the other saves its new tokens.
 */
async function replaceGrant(
  id: string,
  current: string,
  encryptedGrant: string | null,
) {
  const rows = await db
    .update(websiteConnections)
    .set({ encryptedGrant, updatedAt: now })
    .where(
      and(
        eq(websiteConnections.id, id),
        or(
          eq(websiteConnections.encryptedGrant, current),
          isNull(websiteConnections.encryptedGrant),
        ),
      ),
    )
    .returning({ id: websiteConnections.id });
  return rows.length > 0;
}

async function setSite(
  owner: WebsiteOwner,
  provider: WebsiteProvider,
  site: { id: string; name: string; url: string | null },
) {
  await db
    .update(websiteConnections)
    .set({
      siteId: site.id,
      siteName: site.name,
      siteUrl: site.url,
      updatedAt: now,
    })
    .where(ownedBy(owner, provider));
}

async function remove(owner: WebsiteOwner, provider: WebsiteProvider) {
  await db.delete(websiteConnections).where(ownedBy(owner, provider));
}

export const WebsiteConnectionRepository = {
  list,
  get,
  saveSignIn,
  replaceGrant,
  setSite,
  remove,
};
