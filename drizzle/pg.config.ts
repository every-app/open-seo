import { defineConfig } from "drizzle-kit";
import { loadLocalEnv } from "../scripts/cli-utils";

// Pull POSTGRES_DATABASE_URL from .env.local (no-op if already in the shell env)
// for the drizzle-kit commands that connect, such as studio. Migrations are
// applied by scripts/migrate-pg.ts instead.
loadLocalEnv();

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/pg/schema.ts",
  out: "./drizzle/pg",
  dbCredentials: {
    url: process.env.POSTGRES_DATABASE_URL!,
  },
});
