import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { type Column, getTableName, is, Table } from "drizzle-orm";
import { getTableConfig as sqliteConfig } from "drizzle-orm/sqlite-core";
import { getTableConfig as pgConfig } from "drizzle-orm/pg-core";
import { z } from "zod";
import * as sqlite from "../src/db/d1/schema";
import * as pg from "../src/db/pg/schema";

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

async function tables(dialect: Dialect, schema: Record<string, unknown>) {
  const directory = dialect === "pg" ? "src/db/pg" : "src/db";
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
        `Export ${name} from src/db/${dialect === "pg" ? "pg" : "d1"}/schema.ts (${file}).`,
      );
      if (file === "better-auth-schema.ts") auth.add(name);
    }
  }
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

function checkMigrations(dialect: Dialect, generated: unknown) {
  const dir = `drizzle/${dialect}`;
  const { entries } = journal.parse(json(`${dir}/meta/_journal.json`));
  const sql = readdirSync(dir).filter((name) => name.endsWith(".sql"));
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
    const command = dialect === "pg" ? "pg" : "d1";
    throw new Error(
      `${dir} snapshot does not match the ${field} in the schema. Run pnpm db:generate:${command} and commit the migration.`,
    );
  }
  console.log(`${dialect}: ${sql.length} migrations, snapshot matches schema`);
}

const d1Tables = await tables("sqlite", sqlite);
const pgTables = await tables("pg", pg);
assert.deepEqual(new Set(pgTables.keys()), new Set(d1Tables.keys()));
for (const [name, table] of d1Tables)
  assert.deepEqual(pgTables.get(name), table);
console.log(`SQLite and Postgres agree on ${d1Tables.size} tables.`);
if (!process.argv.includes("--before-generate")) {
  const { generateDrizzleJson, generateSQLiteDrizzleJson } =
    await import("drizzle-kit/api");
  checkMigrations("sqlite", await generateSQLiteDrizzleJson(sqlite));
  checkMigrations("pg", generateDrizzleJson(pg));
}
