import { defineConfig } from "drizzle-kit";
import { loadLocalEnv } from "../scripts/cli-utils";

// Migrations for the Postgres tables a fork adds (src/db/fork/pg/schema.ts).
// Drizzle's Postgres migrator applies a journal in timestamp order, so the
// fork's journal gets a migrations table of its own; otherwise an upstream
// migration generated before a fork migration would never run.
loadLocalEnv();

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/fork/pg/schema.ts",
  out: "./drizzle/pg-fork",
  migrations: { table: "__drizzle_migrations_fork" },
  dbCredentials: {
    url: process.env.POSTGRES_DATABASE_URL!,
  },
});
