import { z } from "zod";
import {
  CRAWL_MAX_PAGES,
  MAP_MAX_ROWS,
  WebResearchService,
} from "@/server/lib/context/web-research";
import { WEB_RESEARCH_QUOTES as quote } from "@/server/lib/context/pricing";
import { mcpResponse } from "@/server/mcp/formatters";
import {
  UNTRUSTED,
  paidAnnotations,
} from "@/server/mcp/tools/web-research-shared";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import {
  formatMcpTable,
  truncatedCell,
  type McpTableColumn,
} from "@/server/mcp/table";

// Web research tools: live search, page reads, site maps, crawls, news and
// brand profiles, read through the web data provider (lib/context). Their
// descriptions follow the provider's own tool descriptions.

// --- search_web ---

const searchWebInput = {
  projectId: projectIdSchema,
  query: z
    .string()
    .min(1)
    .max(500)
    .describe(
      "Search query (up to 500 characters). Accepts natural language and search operators such as `site:`, `-site:`, `inurl:`, `intitle:`, quoted phrases, and `OR`.",
    ),
  numResults: z
    .number()
    .int()
    .min(1)
    .max(10)
    .optional()
    .describe("Number of results to return, from 1 to 10. Default 10."),
  includeDomains: z
    .array(z.string().min(1))
    .max(20)
    .optional()
    .describe("Only return results from these domains, such as `arxiv.org`."),
  excludeDomains: z
    .array(z.string().min(1))
    .max(20)
    .optional()
    .describe("Leave out results from these domains, such as `pinterest.com`."),
  freshness: z
    .enum(["last_24_hours", "last_week", "last_month", "last_year"])
    .optional()
    .describe("Restrict results to content published within this window."),
  country: z
    .string()
    .regex(/^[A-Za-z]{2}$/)
    .optional()
    .describe(
      "Localize results to this country, as an ISO 3166-1 alpha-2 code such as `us` or `de`.",
    ),
  includeContent: z
    .boolean()
    .optional()
    .describe(
      `Scrape each result page to Markdown, clipped to 3,000 characters per result. 10 results then cost ~${quote.searchWithContent} credits.`,
    ),
} as const;

const searchWebOutput = z.looseObject({
  results: z.array(
    z.looseObject({
      rank: z.number(),
      title: z.string(),
      url: z.string(),
      domain: z.string().nullable(),
      description: z.string(),
      highlights: z.string(),
      content: z.string().optional(),
    }),
  ),
  ...optionalMetaOutputSchema,
});

export const searchWebTool = {
  name: "search_web",
  config: {
    title: "Search the web",
    description: `Search the live web and optionally return Markdown or query-relevant highlights for ranked results in the same call. Use this to discover sources, answer current questions, or research a topic when the exact page URL is unknown. When a URL is already known, use scrape_page instead. For Google rankings and SERP positions, use get_serp_results. Costs ~${quote.search} credits for 10 results, ~${quote.searchWithContent} with includeContent. ${UNTRUSTED}`,
    inputSchema: searchWebInput,
    outputSchema: searchWebOutput,
    annotations: paidAnnotations,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof searchWebInput>>, context) => {
      const { results } = await WebResearchService.searchWeb(context.billing, {
        query: args.query,
        numResults: args.numResults ?? 10,
        includeDomains: args.includeDomains,
        excludeDomains: args.excludeDomains,
        freshness: args.freshness,
        country: args.country,
        includeContent: args.includeContent ?? false,
      });
      const text =
        results.length === 0
          ? `No results for "${args.query}".`
          : results
              .map((result) =>
                [
                  `#${result.rank} ${result.title}`,
                  result.url,
                  result.highlights || result.description,
                  result.content ? `Page content:\n${result.content}` : "",
                ]
                  .filter(Boolean)
                  .join("\n"),
              )
              .join("\n\n");
      return mcpResponse({
        text,
        meta: { projectId: args.projectId },
        structuredContent: { results },
      });
    },
  ),
};

// --- map_website ---

const mapWebsiteInput = {
  projectId: projectIdSchema,
  domain: z.string().min(1).describe("Domain to map, such as `stripe.com`."),
  search: z
    .string()
    .min(2)
    .max(200)
    .optional()
    .describe("Filter URLs by a topic or phrase, most relevant first."),
  urlRegex: z
    .string()
    .min(1)
    .max(256)
    .optional()
    .describe(
      "Only return URLs matching this RE2 regex (no lookahead or backreferences). Only matches count toward `maxLinks`.",
    ),
  includeSubdomains: z
    .boolean()
    .optional()
    .describe("Include URLs on subdomains."),
  maxLinks: z
    .number()
    .int()
    .min(1)
    .max(MAP_MAX_ROWS)
    .optional()
    .describe(
      `Maximum number of URLs to return, up to ${MAP_MAX_ROWS}. Default ${MAP_MAX_ROWS}. Same price.`,
    ),
} as const;

const mapWebsiteOutput = z.looseObject({
  domain: z.string(),
  urls: z.array(
    z.looseObject({
      url: z.string(),
      title: z.string().nullable(),
      description: z.string().nullable(),
      language: z.string().nullable(),
    }),
  ),
  ...optionalMetaOutputSchema,
});

type MappedUrl = Awaited<
  ReturnType<typeof WebResearchService.mapWebsite>
>["urls"][number];

const MAP_COLUMNS: McpTableColumn<MappedUrl>[] = [
  { header: "url", value: (row) => row.url },
  { header: "title", value: (row) => row.title, format: truncatedCell(100) },
  {
    header: "description",
    value: (row) => row.description,
    format: truncatedCell(120),
  },
  { header: "language", value: (row) => row.language },
];

export const mapWebsiteTool = {
  name: "map_website",
  config: {
    title: "Map a website's URLs",
    description: `Map a website's URLs using a web index, with available page titles, descriptions, and languages. Filter by URL pattern or search phrase without retrieving every page body. The index can miss pages or titles; search_web with a site: query finds pages on a topic. Use scrape_page for one page or crawl_website for content from several pages. Returns up to ${MAP_MAX_ROWS} URLs. Costs ~${quote.map} credits, ~${quote.mapWithSearch} with search. ${UNTRUSTED}`,
    inputSchema: mapWebsiteInput,
    outputSchema: mapWebsiteOutput,
    annotations: paidAnnotations,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof mapWebsiteInput>>, context) => {
      const map = await WebResearchService.mapWebsite(context.billing, {
        domain: args.domain,
        search: args.search,
        urlRegex: args.urlRegex,
        includeSubdomains: args.includeSubdomains ?? false,
        maxLinks: args.maxLinks ?? MAP_MAX_ROWS,
      });
      const text =
        map.urls.length === 0
          ? `No URLs found for ${map.domain}.`
          : `${map.urls.length} URLs on ${map.domain}:\n${formatMcpTable(map.urls, MAP_COLUMNS)}`;
      return mcpResponse({
        text,
        meta: { projectId: args.projectId },
        structuredContent: map,
      });
    },
  ),
};

// --- crawl_website ---

const crawlWebsiteInput = {
  projectId: projectIdSchema,
  url: z
    .string()
    .min(1)
    .describe("Start URL, including `http://` or `https://`."),
  maxPages: z
    .number()
    .int()
    .min(1)
    .max(CRAWL_MAX_PAGES)
    .optional()
    .describe(
      `Maximum number of pages to crawl, up to ${CRAWL_MAX_PAGES}. Default 10. Charged per page crawled.`,
    ),
  maxDepth: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe(
      "Maximum link depth from the start URL. `0` crawls only the start URL. Omit for no depth limit.",
    ),
  urlRegex: z
    .string()
    .min(1)
    .max(256)
    .optional()
    .describe(
      "Only follow and scrape URLs matching this RE2 regex (no lookahead or backreferences).",
    ),
  excludeUrlRegex: z
    .string()
    .min(1)
    .max(256)
    .optional()
    .describe(
      "Never follow or scrape URLs matching this RE2 regex (no lookahead or backreferences), even when they match `urlRegex`. The start URL is always scraped.",
    ),
} as const;

const crawlWebsiteOutput = z.looseObject({
  pages: z.array(
    z.looseObject({
      url: z.string(),
      title: z.string().nullable(),
      depth: z.number(),
      statusCode: z.number(),
      success: z.boolean(),
      description: z.string().nullable(),
      content: z.string(),
      contentTruncated: z.boolean(),
    }),
  ),
  ...optionalMetaOutputSchema,
});

export const crawlWebsiteTool = {
  name: "crawl_website",
  config: {
    title: "Crawl a website",
    description: `Start from a URL, follow relevant internal links, and return clean Markdown for multiple pages in one synchronous request. Use map_website for URLs only. Crawls up to ${CRAWL_MAX_PAGES} pages, and each page's Markdown is clipped to 1,500 characters; use scrape_page to read one page in full. Costs ~${quote.crawl10} credits for 10 pages, charged per page crawled: less per page than separate scrape_page calls. For a site's SEO issues, use run_site_audit. ${UNTRUSTED}`,
    inputSchema: crawlWebsiteInput,
    outputSchema: crawlWebsiteOutput,
    annotations: paidAnnotations,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof crawlWebsiteInput>>, context) => {
      const { pages } = await WebResearchService.crawlWebsite(context.billing, {
        url: args.url,
        maxPages: args.maxPages ?? 10,
        maxDepth: args.maxDepth,
        urlRegex: args.urlRegex,
        excludeUrlRegex: args.excludeUrlRegex,
      });
      const text =
        pages.length === 0
          ? "No pages were crawled."
          : pages
              .map((page) =>
                [
                  `${page.url} (depth ${page.depth}, HTTP ${page.statusCode})`,
                  page.title ? `Title: ${page.title}` : "",
                  page.success
                    ? `Page content:\n${page.content || "—"}`
                    : "Failed to load.",
                ]
                  .filter(Boolean)
                  .join("\n"),
              )
              .join("\n\n");
      return mcpResponse({
        text,
        meta: { projectId: args.projectId },
        structuredContent: { pages },
      });
    },
  ),
};
