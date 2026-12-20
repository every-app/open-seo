// Postgres tables a fork adds to OpenSEO. Upstream ships this file empty.
//
// Put each table in src/db/fork/pg/<name>.schema.ts, export it here, and keep
// the SQLite twin in ../d1/schema.ts in step. `pnpm db:check` fails when the
// two disagree. See docs/LOCAL_DEVELOPMENT.md, "Adding tables in a fork".
// oxlint-disable-next-line unicorn/require-module-specifiers -- a fork adds its exports here
export {};
