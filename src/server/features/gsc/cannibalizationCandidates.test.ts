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

    expect(candidates).toEqual([
      expect.objectContaining({
        query: "jaleco feminino",
        impressions: 65,
        samePageType: false,
        pages: expect.arrayContaining([
          expect.objectContaining({ impressions: 40 }),
          expect.objectContaining({ impressions: 25 }),
        ]),
      }),
    ]);
  });

  it("does not count tracking-parameter duplicates as competing pages", () => {
    const candidates = buildCannibalizationCandidates([
      row("scrub", "https://jaleca.com.br/scrub?utm_source=x", 30),
      row("scrub", "https://jaleca.com.br/scrub", 20),
    ]);

    expect(candidates).toEqual([]);
  });
});
