import { creditsForProviderUsd } from "@/shared/billing";
import { CONTEXT_USD_PER_CREDIT } from "@/shared/audit-rendering";

// Upper bounds, in Context credits, for what one web research call can cost
// (docs.context.dev/account/credits). The hold is this estimate; the settle
// charges what Context reports.
export const contextPricing = {
  /** 1 per 10 results, +1 per 10 with highlights, +1 per result with Markdown. */
  search: (input: { numResults: number; includeContent: boolean }) =>
    2 * Math.ceil(input.numResults / 10) +
    (input.includeContent ? input.numResults : 0),
  /** 1 base (includes Markdown, HTML, screenshot, or prebuilt parser), +1 highlights, +4 JSON extraction. */
  scrape: (input: { query?: string; hasJsonSchema?: boolean }) =>
    1 + (input.query ? 1 : 0) + (input.hasJsonSchema ? 4 : 0),
  /** 1, or 2 with a search phrase. */
  map: (input: { search?: string }) => (input.search ? 2 : 1),
  /** 1 per successful page. */
  crawl: (input: { maxPages: number }) => input.maxPages,
  /** 1 per 10 articles; an empty page is free. */
  news: (input: { limit: number }) => Math.ceil(input.limit / 10),
  brand: () => 10,
  /** 2 per non-empty page in fast mode, 10 in ultra mode; empty pages are free. */
  companySearch: (input: { mode: "fast" | "ultra" }) =>
    input.mode === "ultra" ? 10 : 2,
  /** 10 per non-empty page in fast or explicit mode, 50 in ultra mode; empty pages are free. */
  peopleSearch: (input: { mode: "fast" | "ultra" }) =>
    input.mode === "ultra" ? 50 : 10,
  /** 20 per matched candidate; not_found is free. */
  peopleEnrich: () => 20,
  styleguide: () => 10,
  /** 10 for fast, 100 for ultra. */
  answers: (input: { mode: "fast" | "ultra" }) =>
    input.mode === "ultra" ? 100 : 10,
} as const;

/** OpenSEO credits for a number of Context credits, at the standard markup. */
export function webResearchCredits(contextCredits: number): number {
  return creditsForProviderUsd(contextCredits * CONTEXT_USD_PER_CREDIT);
}

/** OpenSEO credits for typical calls, quoted in the tool descriptions. */
export const WEB_RESEARCH_QUOTES = {
  search: webResearchCredits(
    contextPricing.search({ numResults: 10, includeContent: false }),
  ),
  searchWithContent: webResearchCredits(
    contextPricing.search({ numResults: 10, includeContent: true }),
  ),
  scrape: webResearchCredits(contextPricing.scrape({})),
  scrapeWithQuery: webResearchCredits(contextPricing.scrape({ query: "q" })),
  scrapeWithJson: webResearchCredits(
    contextPricing.scrape({ hasJsonSchema: true }),
  ),
  scrapeWithQueryAndJson: webResearchCredits(
    contextPricing.scrape({ query: "q", hasJsonSchema: true }),
  ),
  map: webResearchCredits(contextPricing.map({})),
  mapWithSearch: webResearchCredits(contextPricing.map({ search: "q" })),
  crawl10: webResearchCredits(contextPricing.crawl({ maxPages: 10 })),
  news10: webResearchCredits(contextPricing.news({ limit: 10 })),
  brand: webResearchCredits(contextPricing.brand()),
  companySearchFast: webResearchCredits(
    contextPricing.companySearch({ mode: "fast" }),
  ),
  companySearchUltra: webResearchCredits(
    contextPricing.companySearch({ mode: "ultra" }),
  ),
  peopleSearchFast: webResearchCredits(
    contextPricing.peopleSearch({ mode: "fast" }),
  ),
  peopleSearchUltra: webResearchCredits(
    contextPricing.peopleSearch({ mode: "ultra" }),
  ),
  peopleEnrich: webResearchCredits(contextPricing.peopleEnrich()),
  styleguide: webResearchCredits(contextPricing.styleguide()),
  answersFast: webResearchCredits(contextPricing.answers({ mode: "fast" })),
  answersUltra: webResearchCredits(contextPricing.answers({ mode: "ultra" })),
} as const;
