import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { agentThreads, agentTurns, websiteChanges } from "@/db/schema";
import type { WebsiteChangeStatus } from "@/shared/websites";
import type { WebsiteOwner } from "./WebsiteConnectionRepository";

type WebsiteChangeRow = typeof websiteChanges.$inferSelect;

/** A change belongs to whoever owns the chat it was suggested in. */
function ownedTurns(owner: WebsiteOwner) {
  return db
    .select({ id: agentTurns.id })
    .from(agentTurns)
    .innerJoin(agentThreads, eq(agentThreads.id, agentTurns.threadId))
    .where(
      and(
        eq(agentThreads.projectId, owner.projectId),
        eq(agentThreads.userId, owner.userId),
      ),
    );
}

async function insert(change: Omit<WebsiteChangeRow, "message" | "updatedAt">) {
  await db
    .insert(websiteChanges)
    .values({ ...change, updatedAt: change.createdAt });
}

async function get(
  owner: WebsiteOwner,
  id: string,
): Promise<WebsiteChangeRow | null> {
  const [row] = await db
    .select()
    .from(websiteChanges)
    .where(
      and(
        eq(websiteChanges.id, id),
        inArray(websiteChanges.turnId, ownedTurns(owner)),
      ),
    )
    .limit(1);
  return row ?? null;
}

function listRecent(owner: WebsiteOwner, limit: number) {
  return db
    .select()
    .from(websiteChanges)
    .where(inArray(websiteChanges.turnId, ownedTurns(owner)))
    .orderBy(desc(websiteChanges.createdAt))
    .limit(limit);
}

/** Moves a change on only from `from`, so two clicks can't both apply it. */
async function move(
  id: string,
  from: WebsiteChangeStatus,
  to: WebsiteChangeStatus,
  message: string | null = null,
) {
  const rows = await db
    .update(websiteChanges)
    .set({ status: to, message, updatedAt: new Date().toISOString() })
    .where(and(eq(websiteChanges.id, id), eq(websiteChanges.status, from)))
    .returning({ id: websiteChanges.id });
  return rows.length > 0;
}

export const WebsiteChangeRepository = { insert, get, listRecent, move };
