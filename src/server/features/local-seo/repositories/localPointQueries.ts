import { and, eq, inArray } from "drizzle-orm";
import { chunk } from "remeda";
import { db } from "@/db";
import { getDatabaseProvider } from "@/db/provider";
import { runBatch } from "@/db/runBatch";
import {
  localRankBusinesses,
  localRankPoints,
  localRankResults,
} from "@/db/schema";
import { LocalPointStatus } from "@/shared/local-seo";
import type { LocalPointRow } from "./LocalSeoRepository";

type BusinessRow = typeof localRankBusinesses.$inferInsert;

export async function getPendingPointIds(pointIds: string[]) {
  const rows = await db
    .select({ id: localRankPoints.id })
    .from(localRankPoints)
    .where(
      and(
        inArray(localRankPoints.id, pointIds),
        eq(localRankPoints.status, LocalPointStatus.Pending),
      ),
    );
  return new Set(rows.map((row) => row.id));
}

export async function savePoint(
  point: Pick<LocalPointRow, "id" | "scanId">,
  businesses: BusinessRow[],
  rankings: { businessId: string; rank: number }[],
  rank: number | null,
  resultsCount: number,
) {
  // D1 allows 100 parameters per statement. Each business binds nine.
  const businessBatchSize = getDatabaseProvider() === "d1" ? 10 : 100;
  const results = rankings.map((result) => ({
    id: crypto.randomUUID(),
    pointId: point.id,
    ...result,
  }));
  await runBatch((tx) => [
    ...chunk(businesses, businessBatchSize).map((batch) =>
      tx.insert(localRankBusinesses).values(batch).onConflictDoNothing(),
    ),
    ...chunk(results, 25).map((batch) =>
      tx.insert(localRankResults).values(batch).onConflictDoNothing(),
    ),
    tx
      .update(localRankPoints)
      .set({
        status: LocalPointStatus.Completed,
        rank,
        resultsCount,
        error: null,
        collectedAt: new Date().toISOString(),
      })
      .where(eq(localRankPoints.id, point.id)),
  ]);
}
