import { expect, it } from "vitest";
import { timeSearch, withKeywordTimings } from "./searchTiming";

it("keeps overlapping searches separate and limits analytics to numeric stage fields", async () => {
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- existing nested helper
  const run = (operation: string) =>
    withKeywordTimings(async () => {
      await Promise.all([
        timeSearch(
          "provider",
          `/v3/dataforseo_labs/google/${operation}/live`,
          async () => [],
        ),
        timeSearch("provider", "/v3/unknown", async () => []),
        timeSearch("cache_read", "keywords", async () => null),
      ]);
      return { rows: [] };
    });
  const [suggestions, ideas] = await Promise.all([
    run("keyword_suggestions"),
    run("keyword_ideas"),
  ]);
  const common = ["cache_read_max_ms", "server_ms"];
  expect(Object.keys(suggestions.timings)).toEqual(
    expect.arrayContaining([
      ...common,
      "suggestions_ms",
      "suggestions_start_ms",
    ]),
  );
  expect(suggestions.timings).not.toHaveProperty("ideas_ms");
  expect(Object.keys(ideas.timings)).toEqual(
    expect.arrayContaining([...common, "ideas_ms", "ideas_start_ms"]),
  );
  expect(ideas.timings).not.toHaveProperty("suggestions_ms");
  for (const result of [suggestions, ideas]) {
    expect(Object.keys(result.timings)).toHaveLength(4);
    expect(Object.values(result.timings).every(Number.isFinite)).toBe(true);
  }
});
