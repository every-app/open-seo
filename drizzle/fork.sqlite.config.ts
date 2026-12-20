import { defineConfig } from "drizzle-kit";

// Migrations for the SQLite tables a fork adds (src/db/fork/d1/schema.ts).
// They keep a journal of their own, so an upstream release that adds
// migrations never collides with them. `pnpm db:generate:fork` runs this and
// then copies each migration into drizzle/sqlite as a 9000-series file, which
// every D1 applier (wrangler, Alchemy, Every App, the Docker runtime) runs
// after upstream's numbered migrations. Upstream has no fork tables, so this
// folder does not exist in the upstream repository.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/fork/d1/schema.ts",
  out: "./drizzle/sqlite-fork",
});
