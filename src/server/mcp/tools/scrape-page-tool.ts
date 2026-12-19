import { z } from "zod";
import {
  PREBUILT_PARSERS,
  SCRAPE_DEFAULT_MAX_CHARS,
  SCRAPE_MAX_CHARS,
  SCRAPE_PARSER_MAX_LIMIT,
  WebResearchService,
} from "@/server/lib/context/web-research";
import { WEB_RESEARCH_QUOTES as quote } from "@/server/lib/context/pricing";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import {
  UNTRUSTED,
  paidAnnotations,
} from "@/server/mcp/tools/web-research-shared";

const scrapePageInput = {
  projectId: projectIdSchema,
  url: z.string().min(1).describe("Public HTTP or HTTPS URL to scrape."),
  query: z
    .string()
    .min(1)
    .max(2000)
    .optional()
    .describe(
      "Question or topic to find relevant passages for. Returns those excerpts instead of the whole page.",
    ),
  maxChars: z
    .number()
    .int()
    .min(500)
    .max(SCRAPE_MAX_CHARS)
    .optional()
    .describe(
      `Most characters of page content to return, default ${SCRAPE_DEFAULT_MAX_CHARS.toLocaleString("en-US")}, up to ${SCRAPE_MAX_CHARS.toLocaleString("en-US")}. Same price.`,
    ),
  parser: z
    .enum(PREBUILT_PARSERS)
    .optional()
    .describe(
      "Prebuilt site reader to extract structured data from supported sites (Reddit, G2, Google Play, Apple App Store, Google Maps, Yelp, TripAdvisor, TikTok, Instagram) or page elements (`emails`, `phone-numbers`, `links`). Same base price.",
    ),
  parserSort: z
    .enum(["newest", "oldest", "relevant", "highest", "lowest"])
    .optional()
    .describe("Review sort order for `google-maps-reviews` only."),
  parserLimit: z
    .number()
    .int()
    .min(1)
    .max(SCRAPE_PARSER_MAX_LIMIT)
    .optional()
    .describe(
      `Maximum reviews, comments, or items to return (up to ${SCRAPE_PARSER_MAX_LIMIT}). Only for \`google-maps-reviews\` and \`reddit-*\` parsers.`,
    ),
  screenshot: z
    .enum(["viewport", "fullPage"])
    .optional()
    .describe(
      "Capture a JPEG screenshot of the page (`viewport` for above the fold, `fullPage` for the entire page), returned as an image block. Same base price.",
    ),
  viewport: z
    .object({
      width: z.number().int().min(240).max(7680),
      height: z.number().int().min(240).max(4320),
    })
    .optional()
    .describe(
      "Browser window size in CSS pixels to render the page at, such as { width: 390, height: 844 } for a phone. Changes the screenshot and any layout or content that depends on screen size. Defaults to a desktop window. Same price.",
    ),
  includeHtml: z
    .boolean()
    .optional()
    .describe(
      "Also return the whole page's rendered HTML, <head> included, up to 2 MB. The Markdown content and SEO counts then cover the whole page instead of only the main content. Same price.",
    ),
  jsonSchema: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      `JSON Schema for the object to extract, not an example object. Must describe a top-level object, up to 50 KB. Makes total cost ~${quote.scrapeWithJson} credits.`,
    ),
  jsonInstructions: z
    .string()
    .min(1)
    .max(2000)
    .optional()
    .describe(
      "Extra guidance for JSON extraction, such as which facts to prefer or how to read a field. Only with `jsonSchema`.",
    ),
} as const;

const scrapePageOutput = z.looseObject({
  url: z.string(),
  finalUrl: z.string(),
  seo: z
    .looseObject({
      title: z.string().nullable(),
      metaDescription: z.string().nullable(),
      canonical: z.string().nullable(),
      robots: z.string().nullable(),
      h1: z.array(z.string()),
      h2: z.array(z.string()),
      // Like the link and image counts, covers the main content only, or the
      // whole page with includeHtml.
      wordCount: z
        .number()
        .describe(
          "Words in the main content, or the whole page with includeHtml.",
        ),
      schemaTypes: z.array(z.string()),
      internalLinks: z.number(),
      externalLinks: z.number(),
      nofollowLinks: z.number(),
      images: z.number(),
      imagesMissingAlt: z.number(),
      hreflang: z.array(z.string()),
      ogTitle: z.string().nullable(),
      ogDescription: z.string().nullable(),
    })
    .nullable(),
  content: z.string(),
  contentTruncated: z.boolean(),
  parser: z.string().optional(),
  parsed: z.record(z.string(), z.unknown()).nullable().optional(),
  extractedJson: z.record(z.string(), z.unknown()).nullable().optional(),
  extractedJsonTruncated: z.boolean().optional(),
  html: z.string().nullable().optional(),
  htmlTruncated: z.boolean().optional(),
  screenshot: z
    .looseObject({
      captured: z.boolean(),
      mimeType: z.string().nullable(),
      bytes: z.number(),
    })
    .optional(),
  ...optionalMetaOutputSchema,
});

type ScrapedPage = Awaited<
  ReturnType<typeof WebResearchService.scrapePage>
>["page"];

const list = (values: string[]) => (values.length ? values.join(" | ") : "—");

function seoText(seo: NonNullable<ScrapedPage["seo"]>, wholePage: boolean) {
  const where = wholePage ? "on the page" : "in main content";
  return [
    `Title: ${seo.title ?? "—"}`,
    `Meta description: ${seo.metaDescription ?? "—"}`,
    `Canonical: ${seo.canonical ?? "—"}`,
    `Robots: ${seo.robots ?? "—"}`,
    `H1: ${list(seo.h1)}`,
    `H2: ${list(seo.h2)}`,
    `Words ${where}: ${seo.wordCount}`,
    `Schema types: ${list(seo.schemaTypes)}`,
    `Links ${where}: ${seo.internalLinks} internal, ${seo.externalLinks} external, ${seo.nofollowLinks} nofollow`,
    `Images ${where}: ${seo.images} (${seo.imagesMissingAlt} missing alt)`,
    ...(seo.hreflang.length ? [`Hreflang: ${list(seo.hreflang)}`] : []),
  ].join("\n");
}

function clippedJson(value: Record<string, unknown>, maxChars: number) {
  const formatted = JSON.stringify(value, null, 2);
  return formatted.length <= maxChars
    ? formatted
    : `${formatted.slice(0, maxChars).trimEnd()}…`;
}

export const scrapePageTool = {
  name: "scrape_page",
  config: {
    title: "Read a web page",
    description: `Scrape one known URL and return any combination of Markdown, relevant highlights, the full rendered HTML, a screenshot at a chosen viewport size, schema-shaped JSON, or prebuilt-parser output. Returns the page's main content plus SEO tags (title, meta description, canonical, robots, H1/H2 headings, schema types, and main-content word/link/image counts) at no extra cost. Follows google.com/goto links from get_serp_results. For site-wide SEO issues use run_site_audit; for several pages of one site crawl_website costs less per page. Costs ~${quote.scrape} credits (same with parser or screenshot), ~${quote.scrapeWithQuery} with query, ~${quote.scrapeWithJson} with jsonSchema. ${UNTRUSTED}`,
    inputSchema: scrapePageInput,
    outputSchema: scrapePageOutput,
    annotations: paidAnnotations,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof scrapePageInput>>, context) => {
      const maxChars = args.maxChars ?? SCRAPE_DEFAULT_MAX_CHARS;
      const { page, screenshotImage } = await WebResearchService.scrapePage(
        context.billing,
        {
          url: args.url,
          query: args.query,
          maxChars,
          parser: args.parser,
          parserSort: args.parserSort,
          parserLimit: args.parserLimit,
          screenshot: args.screenshot,
          jsonSchema: args.jsonSchema,
          jsonInstructions: args.jsonInstructions,
          includeHtml: args.includeHtml,
          viewport: args.viewport,
        },
      );
      const sections: string[] = [`Page: ${page.finalUrl}`];
      if (page.seo) {
        sections.push(
          `SEO tags:\n${seoText(page.seo, Boolean(args.includeHtml))}`,
        );
      } else if (!args.parser) {
        sections.push("SEO tags: unavailable");
      }
      if (page.screenshot) {
        sections.push(
          page.screenshot.captured
            ? `Screenshot: captured (${page.screenshot.mimeType}, ${Math.round(page.screenshot.bytes / 1024)} KB, attached as image)`
            : "Screenshot: unavailable",
        );
      }
      if (page.parsed !== undefined) {
        sections.push(
          page.parsed
            ? `Parsed (${page.parser}):\n${clippedJson(page.parsed, maxChars)}`
            : `Parsed (${page.parser}): unavailable`,
        );
      }
      if (page.extractedJson !== undefined) {
        sections.push(
          page.extractedJson
            ? `Extracted JSON${page.extractedJsonTruncated ? " (source page truncated)" : ""}:\n${clippedJson(page.extractedJson, maxChars)}`
            : "Extracted JSON: unavailable",
        );
      }
      if (page.content || (!args.parser && !args.jsonSchema)) {
        sections.push(
          `${args.query ? "Relevant excerpts" : "Page content"}${page.contentTruncated ? " (truncated; raise maxChars for more)" : ""}:\n${page.content || "—"}`,
        );
      }
      // Last, so a text block over budget cuts the HTML, not the content.
      if (page.html !== undefined) {
        sections.push(
          page.html === null
            ? "HTML: unavailable"
            : `HTML${page.htmlTruncated ? " (cut at 2 MB)" : ""}:\n${page.html}`,
        );
      }
      return mcpResponse({
        text: sections.join("\n\n"),
        images: screenshotImage
          ? [
              {
                data: screenshotImage.data,
                mimeType: screenshotImage.mimeType,
              },
            ]
          : undefined,
        meta: { projectId: args.projectId },
        structuredContent: page,
      });
    },
  ),
};
