// SQLite tables a fork adds to OpenSEO. Upstream ships this file empty.
//
// Put each table in src/db/fork/<name>.schema.ts, export it here, and keep the
// Postgres twin in ../pg/schema.ts in step. Generate its migrations with
// `pnpm db:generate:fork`, never `pnpm db:generate`: fork migrations keep their
// own journal in drizzle/sqlite-fork so an upstream release never renumbers
// them. See docs/LOCAL_DEVELOPMENT.md, "Adding tables in a fork".
// oxlint-disable-next-line unicorn/require-module-specifiers -- a fork adds its exports here
export {};
