import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { type Column, getTableName, is, Table } from "drizzle-orm";
import { getTableConfig as sqliteConfig } from "drizzle-orm/sqlite-core";
import { getTableConfig as pgConfig } from "drizzle-orm/pg-core";
import { z } from "zod";
import * as sqlite from "../src/db/d1/schema";
import * as pg from "../src/db/pg/schema";
import * as forkSqlite from "../src/db/fork/d1/schema";
import * as forkPg from "../src/db/fork/pg/schema";
import { forkSqliteCopies, isForkCopy } from "./fork-migrations";

type Dialect = "sqlite" | "pg";

// Better Auth's generator can drop hand-added indexes in BOTH dialects.
// Column order matters for lookups. A partial index cannot replace a full one.
const requiredIndexes: Record<string, string[]> = {
  session: ["index(user_id)", "index(updated_at,user_id)"],
  account: [
    "index(user_id)",
    "index(account_id,provider_id)",
    "unique(user_id,provider_id,account_id) partial",
  ],
  verification: ["index(identifier)", "index(expires_at)"],
  organization: ["unique(slug)"],
  member: [
    "index(organization_id)",
    "index(user_id)",
    "unique(organization_id,user_id)",
  ],
  invitation: ["index(organization_id)", "index(email)"],
};

function tableShape(table: Table, dialect: Dialect, auth: boolean) {
  const name = getTableName(table);
  const config = dialect === "pg" ? pgConfig(table) : sqliteConfig(table);
  const { columns } = config;
  const indexes = new Set<string>();
  for (const { config: index } of config.indexes) {
    const keys = index.columns.map((c) =>
      "name" in c ? c.name : "<expression>",
    );
    indexes.add(
      `${index.unique ? "unique" : "index"}(${keys.join(",")})${index.where ? " partial" : ""}`,
    );
  }
  for (const key of requiredIndexes[name] ?? []) {
    assert(
      indexes.has(key),
      `${dialect} ${name} is missing ${key}. Restore it after auth:generate.`,
    );
  }
  // SQLite may represent the same uniqueness guarantee as an index.
  for (const key of config.uniqueConstraints)
    indexes.add(`unique(${key.columns.map((c) => c.name).join(",")})`);
  for (const col of columns)
    if (col.isUnique) indexes.add(`unique(${col.name})`);

  return {
    name,
    // Generated auth columns have dialect-native timestamp and JSON types.
    columns: columns.map((column: Column) => {
      const { notNull, dataType, hasDefault, enumValues } = column;
      return auth
        ? { name: column.name, notNull }
        : { name: column.name, notNull, dataType, hasDefault, enumValues };
    }),
    primaryKey: [
      ...columns.filter((c) => c.primary).map((c) => c.name),
      ...config.primaryKeys.flatMap((k) => k.columns.map((c) => c.name)),
    ],
    indexes,
    foreignKeys: new Set(
      config.foreignKeys.map((fk) => {
        const ref = fk.reference();
        const from = ref.columns.map((c) => c.name).join(",");
        const to = ref.foreignColumns.map((c) => c.name).join(",");
        return `${from}->${getTableName(ref.foreignTable)}(${to}) delete=${fk.onDelete ?? "no action"} update=${fk.onUpdate ?? "no action"}`;
      }),
    ),
    checks: new Set(config.checks.map((check) => check.name)),
  };
}

// The schema files of one dialect and the barrel that must export them:
// upstream's src/db and src/db/pg, or a fork's src/db/fork and src/db/fork/pg.
type Source = { directory: string; barrel: string; fork: boolean };

function source(dialect: Dialect, fork: boolean): Source {
  const root = fork ? "src/db/fork" : "src/db";
  return {
    directory: dialect === "pg" ? `${root}/pg` : root,
    barrel: `${root}/${dialect === "pg" ? "pg" : "d1"}/schema.ts`,
    fork,
  };
}

async function tables(
  dialect: Dialect,
  schema: Record<string, unknown>,
  { directory, barrel, fork }: Source,
) {
  const auth = new Set<string>();
  // A new table missing from both barrels would be invisible to drizzle-kit.
  for (const file of readdirSync(directory)) {
    if (!file.endsWith(".schema.ts") && file !== "better-auth-schema.ts")
      continue;
    const mod: unknown = await import(
      pathToFileURL(resolve(directory, file)).href
    );
    assert(mod && typeof mod === "object");
    for (const [name, value] of Object.entries(mod)) {
      if (!is(value, Table)) continue;
      assert(
        schema[name] === value,
        `Export ${name} from ${barrel} (${file}).`,
      );
      if (file === "better-auth-schema.ts") auth.add(name);
    }
  }
  if (!fork)
    for (const name of Object.keys(requiredIndexes))
      assert(
        auth.has(name),
        `${dialect} is missing the Better Auth table ${name}.`,
      );
  const result = new Map<string, ReturnType<typeof tableShape>>();
  for (const [name, table] of Object.entries(schema)) {
    if (is(table, Table))
      result.set(name, tableShape(table, dialect, auth.has(name)));
  }
  return result;
}

const journal = z.object({
  entries: z.array(z.object({ idx: z.number(), tag: z.string() })).min(1),
});
const snapshot = z.looseObject({ id: z.string(), prevId: z.string() });
const json = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

function checkMigrations(dialect: Dialect, generated: unknown, fork: boolean) {
  const dir = fork ? `drizzle/${dialect}-fork` : `drizzle/${dialect}`;
  const command = fork ? "fork" : dialect === "pg" ? "pg" : "d1";
  if (fork && !existsSync(`${dir}/meta/_journal.json`)) {
    const generatedTables = z
      .object({ tables: z.record(z.string(), z.unknown()) })
      .parse(generated).tables;
    assert(
      Object.keys(generatedTables).length === 0,
      `${dir} has no migrations for the fork tables. Run pnpm db:generate:fork and commit them.`,
    );
    return;
  }
  const { entries } = journal.parse(json(`${dir}/meta/_journal.json`));
  const sql = readdirSync(dir).filter(
    (name) => name.endsWith(".sql") && (fork || !isForkCopy(name)),
  );
  assert.deepEqual(
    new Set(sql),
    new Set(entries.map(({ tag }) => tag + ".sql")),
  );
  const files = readdirSync(`${dir}/meta`).filter((name) =>
    name.endsWith("_snapshot.json"),
  );
  assert.deepEqual(
    new Set(files),
    new Set(entries.map(({ tag }) => tag.split("_")[0] + "_snapshot.json")),
  );
  let previousId: string | undefined;
  let latest;
  for (const [i, { tag, idx }] of entries.entries()) {
    const prefix = tag.split("_")[0];
    assert(
      idx === i && Number(prefix) === i,
      `Out-of-order migration ${dir}/${tag}.sql`,
    );
    latest = snapshot.parse(json(`${dir}/meta/${prefix}_snapshot.json`));
    if (previousId)
      assert(
        latest.prevId === previousId,
        `Broken snapshot chain at ${dir}/${tag}.sql`,
      );
    previousId = latest.id;
  }
  assert(latest);
  // Compare the serialized schema. IDs and rename hints belong to the
  // migration history and change independently of the schema definition.
  const current = snapshot.parse(JSON.parse(JSON.stringify(generated)));
  const fields = new Set([...Object.keys(latest), ...Object.keys(current)]);
  for (const field of ["id", "prevId", "_meta"]) fields.delete(field);
  for (const field of fields) {
    if (isDeepStrictEqual(latest[field], current[field])) continue;
    throw new Error(
      `${dir} snapshot does not match the ${field} in the schema. Run pnpm db:generate:${command} and commit the migration.`,
    );
  }
  console.log(`${dialect}: ${sql.length} migrations, snapshot matches schema`);
}

// The fork's SQLite migrations are mirrored into drizzle/sqlite as 9000-series
// files for the D1 appliers; a stale mirror would ship a migration no fork
// journal describes, or miss one.
function checkForkCopies() {
  const expected = forkSqliteCopies();
  const actual = new Map(
    readdirSync("drizzle/sqlite")
      .filter((name) => name.endsWith(".sql") && isForkCopy(name))
      .map((name) => [name, readFileSync(`drizzle/sqlite/${name}`, "utf8")]),
  );
  assert.deepEqual(
    actual,
    expected,
    "drizzle/sqlite does not mirror drizzle/sqlite-fork. Run pnpm db:generate:fork.",
  );
}

async function checkParity(
  d1: Record<string, unknown>,
  postgres: Record<string, unknown>,
  fork: boolean,
) {
  const d1Tables = await tables("sqlite", d1, source("sqlite", fork));
  const pgTables = await tables("pg", postgres, source("pg", fork));
  assert.deepEqual(new Set(pgTables.keys()), new Set(d1Tables.keys()));
  for (const [name, table] of d1Tables)
    assert.deepEqual(pgTables.get(name), table);
  return d1Tables;
}

const upstream = await checkParity(sqlite, pg, false);
console.log(`SQLite and Postgres agree on ${upstream.size} tables.`);
const fork = await checkParity(forkSqlite, forkPg, true);
for (const name of fork.keys())
  assert(
    !upstream.has(name),
    `Fork table ${name} has the name of an upstream table.`,
  );
if (fork.size > 0)
  console.log(`SQLite and Postgres agree on ${fork.size} fork tables.`);
if (!process.argv.includes("--before-generate")) {
  const { generateDrizzleJson, generateSQLiteDrizzleJson } =
    await import("drizzle-kit/api");
  checkMigrations("sqlite", await generateSQLiteDrizzleJson(sqlite), false);
  checkMigrations("pg", generateDrizzleJson(pg), false);
  checkMigrations("sqlite", await generateSQLiteDrizzleJson(forkSqlite), true);
  checkMigrations("pg", generateDrizzleJson(forkPg), true);
  checkForkCopies();
}
