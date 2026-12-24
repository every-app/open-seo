import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";

export async function createLocalSeoTestDb() {
  const client = createClient({ url: "file::memory:" });
  await client.executeMultiple(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE projects (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL, archived_at TEXT);
    ${readFileSync("drizzle/sqlite/0060_reflective_wrecker.sql", "utf8")}
    ${readFileSync("drizzle/sqlite/0081_bitter_bill_hollister.sql", "utf8")}
    ${readFileSync("drizzle/sqlite/0095_handy_pestilence.sql", "utf8")}
  `);
  return { client, db: drizzle(client) };
}
