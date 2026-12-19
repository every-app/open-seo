import { getDatabaseProvider } from "./provider";
import { d1Db } from "./d1/client";
import { pgDb } from "./pg/client";

// Per-request Postgres client scope (no-op in D1 mode). Re-exported here so
// entrypoints import it from "@/db" rather than the dialect-specific client.
export { withPgClient } from "./pg/client";

// Use only operations both drivers provide. runBatch owns batching and
// transactions, and the underlying clients stay private to the drivers.
type SharedDatabase = Pick<
  typeof d1Db,
  Exclude<keyof typeof d1Db & keyof typeof pgDb, "$client" | "transaction">
>;

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- guarded by pnpm db:check
export const db = (
  getDatabaseProvider() === "postgres" ? pgDb : d1Db
) as SharedDatabase;
