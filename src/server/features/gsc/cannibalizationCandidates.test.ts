import { describe, expect, it } from "vitest";
import { buildCannibalizationCandidates } from "./cannibalizationCandidates";

function row(query: string, page: string, impressions: number) {
  return {
    keys: [query, page],
    clicks: 1,
    impressions,
    ctr: 1 / impressions,
    position: 8,
  };
}

describe("buildCannibalizationCandidates", () => {
  it("keeps query overlap as a candidate and distinguishes page types", () => {
    const candidates = buildCannibalizationCandidates([
      row("jaleco feminino", "https://jaleca.com.br/categoria/jalecos", 40),
      row("jaleco feminino", "https://jaleca.com.br/produto/jaleco-a", 25),
    ]);

    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.query).toBe("jaleco feminino");
    expect(candidates[0]?.impressions).toBe(65);
    expect(candidates[0]?.samePageType).toBe(false);
    expect(
      new Set(candidates[0]?.pages.map((page) => page.impressions)),
    ).toEqual(new Set([25, 40]));
  });

  it("does not count tracking-parameter duplicates as competing pages", () => {
    const candidates = buildCannibalizationCandidates([
      row("scrub", "https://jaleca.com.br/scrub?utm_source=x", 30),
      row("scrub", "https://jaleca.com.br/scrub", 20),
    ]);

    expect(candidates).toEqual([]);
  });
});
