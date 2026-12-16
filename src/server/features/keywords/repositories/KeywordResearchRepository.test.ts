import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { expect, it, vi } from "vitest";
import { KeywordResearchRepository } from "./KeywordResearchRepository";

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db/d1/client", () => ({
  get d1Db() {
    return database;
  },
}));
vi.mock("@/db", () => ({
  get db() {
    return database;
  },
}));

const client = createClient({ url: "file::memory:" });
const database = drizzle(client);

it("batch-updates only the selected market and keeps the last value of a duplicate keyword", async () => {
  await client.execute(`CREATE TABLE keyword_metrics (
    id INTEGER PRIMARY KEY, project_id TEXT, keyword TEXT, location_code INTEGER, language_code TEXT,
    search_volume INTEGER, cpc REAL, competition REAL, keyword_difficulty INTEGER, intent TEXT,
    monthly_searches TEXT, fetched_at TEXT,
    UNIQUE (project_id, keyword, location_code, language_code)
  )`);
  const market = { projectId: "a", locationCode: 2840, languageCode: "en" };
  const metrics = Array.from({ length: 12 }, (_, i) => ({
    keyword: `term ${i}`,
    searchVolume: i,
    cpc: null,
    competition: null,
    keywordDifficulty: null,
    intent: null,
    monthlySearches: "[]",
  }));
  await KeywordResearchRepository.upsertKeywordMetrics(market, metrics);
  await KeywordResearchRepository.upsertKeywordMetrics(
    { ...market, locationCode: 2826 },
    [metrics[0]],
  );
  await KeywordResearchRepository.upsertKeywordMetrics(market, [
    metrics[0],
    { ...metrics[0], searchVolume: 42 },
  ]);
  const result = await client.execute(
    "SELECT location_code, count(*) AS n, sum(search_volume) AS total FROM keyword_metrics GROUP BY location_code ORDER BY location_code",
  );
  expect(result.rows).toEqual([
    { location_code: 2826, n: 1, total: 0 },
    { location_code: 2840, n: 12, total: 108 },
  ]);
  client.close();
});
