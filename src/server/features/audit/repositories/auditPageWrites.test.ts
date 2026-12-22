import { readdirSync, readFileSync } from "node:fs";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { sort } from "remeda";
import { expect, it, vi } from "vitest";
import { auditPages } from "@/db/schema";
import type { CrawledPageResult } from "@/server/lib/audit/types";
import { insertCrawledBatch } from "./auditPageWrites";

const { statementSizes } = vi.hoisted(() => ({
  statementSizes: new Array<number>(),
}));
const sqlite = createClient({ url: "file::memory:" });
const testDb = drizzle(sqlite, {
  logger: { logQuery: (_query, params) => statementSizes.push(params.length) },
});
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({}));
vi.mock("@/db/d1/client", () => ({
  get d1Db() {
    return testDb;
  },
}));

function page(id: string, title: string): CrawledPageResult {
  return {
    id,
    url: `https://example.com/${id}`,
    statusCode: 200,
    fetchClass: "ok",
    redirectUrl: null,
    title,
    metaDescription: "",
    canonicalUrl: null,
    robotsMeta: null,
    xRobotsTag: null,
    headerCanonicalUrl: null,
    ogTitle: null,
    ogDescription: null,
    ogImage: null,
    h1Count: 1,
    h2Count: 0,
    h3Count: 0,
    h4Count: 0,
    h5Count: 0,
    h6Count: 0,
    headingOrder: [],
    wordCount: 10,
    contentHash: null,
    isHtml: true,
    htmlBytes: 100,
    rateLimited: false,
    imagesTotal: 0,
    imagesMissingAlt: 0,
    images: [],
    links: [],
    hasStructuredData: false,
    hreflangTags: [],
    isIndexable: true,
    responseTimeMs: 100,
    crawlDepth: null,
    inSitemap: false,
  };
}

it("saves a retried or repeated page once, with its last values, within D1's parameter limit", async () => {
  for (const file of sort(readdirSync("drizzle/sqlite"), (a, b) =>
    a.localeCompare(b),
  ))
    if (file.endsWith(".sql"))
      await sqlite.executeMultiple(
        readFileSync(`drizzle/sqlite/${file}`, "utf8"),
      );
  await sqlite.execute("PRAGMA foreign_keys = OFF");
  const ids = ["a", "b", "c", "d"];

  await insertCrawledBatch(
    "audit",
    ids.map((id) => page(id, "first")),
    [],
  );
  await insertCrawledBatch(
    "audit",
    [...ids.map((id) => page(id, "retry")), page("a", "last")],
    [],
  );

  expect(Math.max(...statementSizes)).toBeLessThanOrEqual(100);
  expect(
    await testDb
      .select({ id: auditPages.id, title: auditPages.title })
      .from(auditPages)
      .orderBy(auditPages.id),
  ).toEqual([
    { id: "a", title: "last" },
    { id: "b", title: "retry" },
    { id: "c", title: "retry" },
    { id: "d", title: "retry" },
  ]);
});
