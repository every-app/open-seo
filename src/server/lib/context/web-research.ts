import { z } from "zod";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import {
  clip,
  deadline,
  hostOf,
  meteredContextCall,
  parseContextResponse,
  WEB_RESEARCH_ERROR,
  publicDomain,
  publicUrl,
} from "@/server/lib/context/metered-call";
import { contextPricing } from "@/server/lib/context/pricing";
import {
  getBrandProfile,
  searchNews,
} from "@/server/lib/context/company-research";
import { searchCompanies } from "@/server/lib/context/company-search";
import {
  enrichPerson,
  searchPeople,
} from "@/server/lib/context/people-research";
import { scrapePage } from "@/server/lib/context/scrape-page";
import {
  getWebsiteStyleguide,
  researchWeb,
} from "@/server/lib/context/web-insights";

export {
  PREBUILT_PARSERS,
  SCRAPE_DEFAULT_MAX_CHARS,
  SCRAPE_MAX_CHARS,
  SCRAPE_PARSER_MAX_LIMIT,
} from "@/server/lib/context/scrape-page";
export { PEOPLE_SENIORITIES } from "@/server/lib/context/people-research";

// The web research tools' reads: live search, page reads, site maps and
// crawls, plus news and brand profiles (company-research.ts).

// --- search_web ---

const SEARCH_HIGHLIGHT_CHARS = 1_200;
const SEARCH_CONTENT_CHARS = 3_000;

const searchResponseSchema = z.object({
  results: z.array(
    z.object({
      url: z.string(),
      title: z.string().nullish(),
      description: z.string().nullish(),
      markdown: z.object({ markdown: z.string().nullish() }).nullish(),
      highlights: z
        .object({ highlights: z.array(z.string()).nullish() })
        .nullish(),
    }),
  ),
});

export type SearchWebInput = {
  query: string;
  numResults: number;
  includeDomains?: string[];
  excludeDomains?: string[];
  freshness?: "last_24_hours" | "last_week" | "last_month" | "last_year";
  country?: string;
  includeContent: boolean;
};

async function searchWeb(
  customer: BillingCustomerContext,
  input: SearchWebInput,
) {
  const { timeoutMs, timeoutOpts } = deadline(45_000);
  const json = await meteredContextCall(
    customer,
    {
      path: "/web/search",
      method: "POST",
      timeoutMs,
      body: {
        query: input.query,
        numResults: input.numResults,
        includeDomains: input.includeDomains,
        excludeDomains: input.excludeDomains,
        freshness: input.freshness,
        country: input.country?.toLowerCase(),
        highlightsOptions: { enabled: true },
        ...(input.includeContent && {
          markdownOptions: { enabled: true, useMainContentOnly: true },
        }),
        timeoutOpts,
      },
    },
    contextPricing.search(input),
    WEB_RESEARCH_ERROR.searchNotFound,
  );
  const data = parseContextResponse("/web/search", searchResponseSchema, json);
  return {
    results: data.results.map((result, index) => ({
      rank: index + 1,
      title: result.title ?? "",
      url: result.url,
      domain: hostOf(result.url),
      description: result.description ?? "",
      highlights: clip(
        (result.highlights?.highlights ?? []).join("\n…\n"),
        SEARCH_HIGHLIGHT_CHARS,
      ).text,
      ...(input.includeContent && {
        content: clip(result.markdown?.markdown ?? "", SEARCH_CONTENT_CHARS)
          .text,
      }),
    })),
  };
}

// --- map_website ---

export const MAP_MAX_ROWS = 500;

const mapResponseSchema = z.object({
  domain: z.string(),
  urls: z.array(
    z.object({
      url: z.string(),
      title: z.string().nullish(),
      description: z.string().nullish(),
      language: z.string().nullish(),
    }),
  ),
});

export type MapWebsiteInput = {
  domain: string;
  search?: string;
  urlRegex?: string;
  includeSubdomains: boolean;
  maxLinks: number;
};

async function mapWebsite(
  customer: BillingCustomerContext,
  input: MapWebsiteInput,
) {
  const domain = publicDomain(input.domain);
  const maxLinks = Math.min(input.maxLinks, MAP_MAX_ROWS);
  const { timeoutMs, timeoutOpts } = deadline(45_000);
  const json = await meteredContextCall(
    customer,
    {
      path: "/web/urls",
      timeoutMs,
      query: {
        domain,
        maxLinks: String(maxLinks),
        includeSubdomains: String(input.includeSubdomains),
        ...(input.search && { search: input.search }),
        ...(input.urlRegex && { urlRegex: input.urlRegex }),
        "timeoutOpts[milliseconds]": String(timeoutOpts.milliseconds),
        "timeoutOpts[behavior]": timeoutOpts.behavior,
      },
    },
    contextPricing.map(input),
    WEB_RESEARCH_ERROR.domainNotFound,
  );
  const data = parseContextResponse("/web/urls", mapResponseSchema, json);
  return {
    domain: data.domain,
    urls: data.urls.slice(0, maxLinks).map((row) => ({
      url: row.url,
      title: row.title ?? null,
      description: row.description ? clip(row.description, 200).text : null,
      language: row.language ?? null,
    })),
  };
}

// --- crawl_website ---

export const CRAWL_MAX_PAGES = 25;
const CRAWL_PAGE_CHARS = 1_500;

const crawlResponseSchema = z.object({
  results: z.array(
    z.object({
      markdown: z.string().nullish(),
      metadata: z.object({
        url: z.string(),
        title: z.string().nullish(),
        crawlDepth: z.number(),
        statusCode: z.number(),
        success: z.boolean(),
        description: z.string().nullish(),
      }),
    }),
  ),
});

export type CrawlWebsiteInput = {
  url: string;
  maxPages: number;
  maxDepth?: number;
  urlRegex?: string;
  excludeUrlRegex?: string;
};

async function crawlWebsite(
  customer: BillingCustomerContext,
  input: CrawlWebsiteInput,
) {
  const url = publicUrl(input.url);
  const maxPages = Math.min(input.maxPages, CRAWL_MAX_PAGES);
  const { timeoutMs, timeoutOpts } = deadline(110_000);
  const json = await meteredContextCall(
    customer,
    {
      path: "/web/crawl",
      method: "POST",
      timeoutMs,
      body: {
        url,
        maxPages,
        maxDepth: input.maxDepth,
        urlRegex: input.urlRegex,
        excludeUrlRegex: input.excludeUrlRegex,
        useMainContentOnly: true,
        timeoutOpts,
      },
    },
    contextPricing.crawl({ maxPages }),
    WEB_RESEARCH_ERROR.pageNotFound,
  );
  const data = parseContextResponse("/web/crawl", crawlResponseSchema, json);
  return {
    pages: data.results.slice(0, maxPages).map((page) => {
      const content = clip(page.markdown ?? "", CRAWL_PAGE_CHARS);
      return {
        url: page.metadata.url,
        title: page.metadata.title || null,
        depth: page.metadata.crawlDepth,
        statusCode: page.metadata.statusCode,
        success: page.metadata.success,
        description: page.metadata.description ?? null,
        content: content.text,
        contentTruncated: content.truncated,
      };
    }),
  };
}

export const WebResearchService = {
  searchWeb,
  scrapePage,
  mapWebsite,
  crawlWebsite,
  searchNews,
  getBrandProfile,
  searchCompanies,
  searchPeople,
  enrichPerson,
  getWebsiteStyleguide,
  researchWeb,
} as const;
