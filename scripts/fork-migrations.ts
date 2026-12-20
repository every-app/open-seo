import { execSync } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// The tables a fork adds (src/db/fork) get migrations of their own, generated
// into drizzle/sqlite-fork and drizzle/pg-fork by `pnpm db:generate:fork`, so
// an upstream release never renumbers them. Every D1 applier (wrangler,
// Alchemy, Every App, the Docker runtime) reads one folder, drizzle/sqlite,
// and tracks what it ran by file name, so `sync` mirrors each fork migration
// there as a 9000-series file: 9000_<name>.sql, 9001_<name>.sql. The appliers
// order files by their number, so these run after upstream's, and their names
// never change, so an install never runs one twice.
//
// Postgres is different: Drizzle's migrator applies a journal in timestamp
// order and remembers the last one, so the fork journal is applied as its own
// run against its own table (drizzle/fork.pg.config.ts) by `migrate-pg`.

const FORK_SERIES = 9000;
const SQLITE_DIR = "drizzle/sqlite";
const SQLITE_FORK_DIR = "drizzle/sqlite-fork";
const PG_FORK_JOURNAL = "drizzle/pg-fork/meta/_journal.json";

const journal = z.object({
  entries: z.array(z.object({ idx: z.number(), tag: z.string() })),
});

/** Whether a drizzle/sqlite file is a mirrored fork migration. */
export function isForkCopy(name: string) {
  return Number(name.split("_")[0]) >= FORK_SERIES;
}

/** The fork migrations drizzle/sqlite should hold, by file name. */
export function forkSqliteCopies() {
  const copies = new Map<string, string>();
  const file = `${SQLITE_FORK_DIR}/meta/_journal.json`;
  if (!existsSync(file)) return copies;
  const { entries } = journal.parse(JSON.parse(readFileSync(file, "utf8")));
  for (const { idx, tag } of entries) {
    const name = `${FORK_SERIES + idx}_${tag.replace(/^\d+_/, "")}.sql`;
    copies.set(name, readFileSync(`${SQLITE_FORK_DIR}/${tag}.sql`, "utf8"));
  }
  return copies;
}

function sync() {
  const copies = forkSqliteCopies();
  for (const name of readdirSync(SQLITE_DIR)) {
    if (name.endsWith(".sql") && isForkCopy(name) && !copies.has(name))
      rmSync(`${SQLITE_DIR}/${name}`);
  }
  for (const [name, sql] of copies) writeFileSync(`${SQLITE_DIR}/${name}`, sql);
  console.log(`${copies.size} fork migrations mirrored into ${SQLITE_DIR}/`);
}

function migratePg() {
  if (!existsSync(PG_FORK_JOURNAL)) {
    console.log("No fork migrations for Postgres.");
    return;
  }
  execSync("drizzle-kit migrate --config drizzle/fork.pg.config.ts", {
    stdio: "inherit",
  });
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  if (command === "sync") sync();
  else if (command === "migrate-pg") migratePg();
  else {
    console.error("Usage: tsx scripts/fork-migrations.ts sync|migrate-pg");
    process.exit(1);
  }
}
