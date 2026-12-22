import { setTimeout } from "node:timers/promises";
import { type MigrationMeta, readMigrationFiles } from "drizzle-orm/migrator";
import { Client, DatabaseError } from "pg";
import { loadLocalEnv, requiredEnv } from "./cli-utils";
import { concurrentIndexes } from "./pg-migration-statements";

// Applies Drizzle's migration files and records them in Drizzle's own table.
// `drizzle-kit migrate` runs every pending file in one transaction, which holds
// each lock until the last file finishes and can't build an index CONCURRENTLY.

// While a migration waits for a busy table, every later query on that table
// queues behind it. So stop waiting, let them through, and try again. This
// limits the wait only, never how long the migration runs.
const LOCK_WAIT = "2s";
// About ten minutes in all, mostly between attempts so queries get through.
const ATTEMPTS = 20;
const RETRY_DELAY_MS = 30_000;
const LOCK_NOT_AVAILABLE = "55P03";

loadLocalEnv();
// The driver drizzle-kit uses, so the URL's SSL options keep their meaning.
const client = new Client({
  connectionString: requiredEnv("POSTGRES_DATABASE_URL"),
});

const record = ({ hash, folderMillis }: MigrationMeta) =>
  client.query(
    "INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)",
    [hash, folderMillis],
  );

async function runInTransaction(migration: MigrationMeta) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await client.query("BEGIN");
      await client.query(`SET LOCAL lock_timeout = '${LOCK_WAIT}'`);
      for (const statement of migration.sql) await client.query(statement);
      await record(migration);
      await client.query("COMMIT");
      return;
    } catch (error) {
      const busy =
        error instanceof DatabaseError && error.code === LOCK_NOT_AVAILABLE;
      // Closing the connection rolls back too.
      if (!busy || attempt === ATTEMPTS) throw error;
      await client.query("ROLLBACK");
      console.log(`A table is busy. Attempt ${attempt} of ${ATTEMPTS} undone.`);
      await setTimeout(RETRY_DELAY_MS);
    }
  }
}

async function buildIndexes(
  migration: MigrationMeta,
  indexes: NonNullable<ReturnType<typeof concurrentIndexes>>,
) {
  // Stopping a build partway leaves an unusable index, so no limits here. The
  // build and its waits let reads and writes through.
  await client.query("SET statement_timeout = 0");
  await client.query("SET lock_timeout = 0");
  // End the build if the deploy job dies, or the next deploy waits for it.
  await client.query("SET client_connection_check_interval = '10s'");
  for (const { name, statement } of indexes) {
    const { rows } = await client.query<{ valid: boolean; builtBy: string }>(
      `SELECT indisvalid AS valid, obj_description(indexrelid, 'pg_class') AS "builtBy"
       FROM pg_index WHERE indexrelid = to_regclass($1)`,
      [name],
    );
    const existing = rows.at(0);
    if (existing?.valid) {
      // An earlier run built this one, then failed on a later index.
      if (existing.builtBy === statement) continue;
      throw new Error(
        `${name} already exists, and this migration didn't finish building it. Run DROP INDEX CONCURRENTLY ${name}, then deploy again to build it.`,
      );
    }
    if (existing) await client.query(`DROP INDEX CONCURRENTLY ${name}`);
    console.log(`Building ${name}`);
    await client.query(statement);
    // Lets a later run recognize it. Postgres rewrites an index's SQL, so the
    // definition it prints can't be compared with this one.
    await client.query(
      `COMMENT ON INDEX ${name} IS ${client.escapeLiteral(statement)}`,
    );
  }
  await record(migration);
}

await client.connect();
try {
  await client.query("CREATE SCHEMA IF NOT EXISTS drizzle");
  await client.query(
    "CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)",
  );
  const { rows } = await client.query<{ created_at: string }>(
    "SELECT created_at FROM drizzle.__drizzle_migrations",
  );
  const applied = new Set(rows.map((row) => Number(row.created_at)));
  const migrations = readMigrationFiles({ migrationsFolder: "drizzle/pg" });
  // By position, because the timestamps are not always in order.
  const pending = migrations.slice(
    migrations.map((m) => applied.has(m.folderMillis)).lastIndexOf(true) + 1,
  );
  for (const migration of pending) {
    const indexes = concurrentIndexes(migration.sql);
    if (indexes) await buildIndexes(migration, indexes);
    else await runInTransaction(migration);
  }
  console.log(`Applied ${pending.length} migrations.`);
} finally {
  await client.end();
}
