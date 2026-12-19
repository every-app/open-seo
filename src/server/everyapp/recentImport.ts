import { gt } from "drizzle-orm";
import { db } from "@/db";
import { everyAppTransfers } from "@/db/schema";

const IMPORT_PAUSE_MS = 60 * 60 * 1000;

// Older versions recorded progress in activeAt and removed the row on finish.
// Preserve their scheduling window without extending it for abandoned copies.
export async function hasRecentEveryAppImport() {
  const cutoff = new Date(Date.now() - IMPORT_PAUSE_MS).toISOString();
  const [recent] = await db
    .select({ activeAt: everyAppTransfers.activeAt })
    .from(everyAppTransfers)
    .where(gt(everyAppTransfers.activeAt, cutoff))
    .limit(1);
  return Boolean(recent);
}
