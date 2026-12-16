import { env } from "cloudflare:workers";
import type { QueryPromise } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { db } from "./index";
import { getDatabaseProvider } from "./provider";
import { d1Db } from "./d1/client";
import { pgDb } from "./pg/client";

export type BatchExecutor = typeof db;

// D1 needs a Drizzle batch item. Postgres awaits that same lazy query.
export type BatchStatement = BatchItem<"sqlite"> & QueryPromise<unknown>;

// D1 caps bound parameters at ~100 per statement; keep batches bounded so each
// runBatch call stays under that limit. (Postgres allows far more, but the same
// chunk size is harmless there.)
export const DB_BATCH_SIZE = 100;

/**
 * Run a set of write statements atomically on either backend.
 *
 * - D1: collected statements run via `db.batch([...])` (one atomic, ordered call).
 * - Postgres: statements run sequentially inside `db.transaction(tx => ...)`
 *   (atomic, and in array order to match D1's batch semantics).
 *
 * Return unawaited Drizzle queries built with the supplied `tx` handle.
 */
export async function runBatch(
  build: (tx: BatchExecutor) => readonly BatchStatement[],
): Promise<void> {
  if (getDatabaseProvider() === "postgres") {
    await pgDb.transaction(async (tx) => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same shared builder surface as @/db
      const statements = build(tx as unknown as BatchExecutor);
      // Sequential to mirror D1's ordered batch contract.
      for (const statement of statements) await statement;
    });
    return;
  }

  const [first, ...rest] = build(d1Db);
  if (first) await d1Db.batch([first, ...rest]);
}

/**
 * Chunk `items` into D1-safe batches and run each chunk atomically via
 * `runBatch`. Shared by repositories that bulk-insert/update (audit pages,
 * rank snapshots, etc.).
 */
export async function executeInBatches<T>(
  items: T[],
  buildStatement: (tx: BatchExecutor, item: T) => BatchStatement,
): Promise<void> {
  for (let i = 0; i < items.length; i += DB_BATCH_SIZE) {
    const chunk = items.slice(i, i + DB_BATCH_SIZE);
    if (chunk.length === 0) continue;
    await runBatch((tx) => chunk.map((item) => buildStatement(tx, item)));
  }
}

/**
 * The standalone Docker edition's legacy import writes prepared D1 SQL rather
 * than Drizzle statements (its raw SQL builder cannot be batched with bound
 * values in 0.45.2). It lives here because every batch goes through this
 * module, which openseo/no-direct-batch enforces.
 */
export async function runD1ImportBatch(statements: D1PreparedStatement[]) {
  if (getDatabaseProvider() !== "d1") {
    throw new Error("Data import requires SQLite");
  }
  if (statements.length) await env.DB.batch(statements);
}
