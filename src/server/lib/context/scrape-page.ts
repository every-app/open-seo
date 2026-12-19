import { z } from "zod";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import {
  MAX_HTML_BYTES,
  truncateToBytes,
} from "@/server/lib/audit/html-response";
import { analyzeHtml } from "@/server/lib/audit/page-analyzer";
import {
  clip,
  contextError,
  deadline,
  meteredContextCall,
  parseContextResponse,
  WEB_RESEARCH_ERROR,
  publicUrl,
} from "@/server/lib/context/metered-call";
import { contextPricing } from "@/server/lib/context/pricing";
import { AppError } from "@/server/lib/errors";

export const SCRAPE_DEFAULT_MAX_CHARS = 8_000;
export const SCRAPE_MAX_CHARS = 40_000;
export const SCRAPE_PARSER_MAX_LIMIT = 200;
const MAX_HEADINGS = 20;
const MAX_JSON_SCHEMA_BYTES = 50_000;
const MAX_SCREENSHOT_BASE64_CHARS = 5_000_000;
const DATA_IMAGE_RE =
  /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+=*)$/;

export const PREBUILT_PARSERS = [
  "google-maps",
  "google-maps-reviews",
  "google-play",
  "google-play-reviews",
  "app-store",
  "app-store-reviews",
  "g2-reviews",
  "instagram-profile",
  "instagram-post",
  "instagram-feed",
  "tiktok-profile",
  "tiktok-video",
  "tiktok-feed",
  "tiktok-comments",
  "tiktok-followers",
  "tiktok-following",
  "tiktok-user-search",
  "reddit-post",
  "reddit-search",
  "reddit-subreddit",
  "reddit-user",
  "yelp-search",
  "yelp-reviews",
  "tripadvisor-reviews",
  "emails",
  "phone-numbers",
  "links",
] as const;

export type PrebuiltParser = (typeof PREBUILT_PARSERS)[number];
export type ParserSort =
  | "newest"
  | "oldest"
  | "relevant"
  | "highest"
  | "lowest";
export type ScreenshotArea = "viewport" | "fullPage";

const PAGE_EXTRACTOR_PARSERS = new Set<PrebuiltParser>([
  "emails",
  "phone-numbers",
  "links",
]);

const LIMIT_PARSERS = new Set<PrebuiltParser>([
  "google-maps-reviews",
  "reddit-post",
  "reddit-search",
  "reddit-subreddit",
  "reddit-user",
]);

const scrapeOutputSchema = <T extends z.ZodType>(data: T) =>
  z
    .object({
      success: z.boolean().nullish(),
      data: data.nullish(),
      error_code: z.string().nullish(),
      isTruncated: z.boolean().nullish(),
    })
    .nullish();

const scrapeResponseSchema = z.object({
  url: z.string(),
  html: scrapeOutputSchema(z.string()),
  markdown: scrapeOutputSchema(z.string()),
  highlights: scrapeOutputSchema(z.array(z.string())),
  screenshot: scrapeOutputSchema(z.string()),
  parsed: scrapeOutputSchema(z.record(z.string(), z.unknown())),
  json: scrapeOutputSchema(z.record(z.string(), z.unknown())),
  metadata: z
    .object({
      headings: z
        .array(z.object({ level: z.number(), text: z.string() }))
        .nullish(),
      jsonLd: z.array(z.unknown()).nullish(),
    })
    .nullish(),
});

/** Every schema.org @type in the page's JSON-LD blocks, including @graph. */
function schemaTypes(blocks: unknown[]): string[] {
  const types = new Set<string>();
  const visit = (node: unknown, depth: number) => {
    if (depth > 4 || types.size >= MAX_HEADINGS) return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child, depth + 1);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    const type: unknown = Reflect.get(node, "@type");
    for (const value of Array.isArray(type) ? type : [type]) {
      if (typeof value === "string") types.add(value);
    }
    visit(Reflect.get(node, "@graph"), depth + 1);
  };
  visit(blocks, 0);
  return [...types];
}

/**
 * The page's SEO tags. The HTML is the main content only, with the page's
 * <head> kept, or the whole page with includeHtml: head tags and the counts
 * come from it, so the counts cover what the HTML covers. Headings and JSON-LD
 * come from Context's metadata, which reads the full page; an H1 or schema
 * block outside the main content still counts.
 */
function seoTags(
  html: string,
  url: string,
  metadata: z.infer<typeof scrapeResponseSchema>["metadata"],
) {
  const page = analyzeHtml(html, url, 200, 0);
  const internalLinks = page.links.filter((link) => link.isInternal).length;
  const headings = (level: number) =>
    (metadata?.headings ?? [])
      .filter((heading) => heading.level === level)
      .map((heading) => heading.text)
      .slice(0, MAX_HEADINGS);
  return {
    title: page.title || null,
    metaDescription: page.metaDescription || null,
    canonical: page.canonical,
    robots: page.robotsMeta,
    h1: metadata?.headings ? headings(1) : page.h1s,
    h2: headings(2),
    wordCount: page.wordCount,
    schemaTypes: schemaTypes(metadata?.jsonLd ?? []),
    internalLinks,
    externalLinks: page.links.length - internalLinks,
    nofollowLinks: page.links.filter((link) => link.isNofollow).length,
    images: page.images.length,
    imagesMissingAlt: page.images.filter((image) => !image.alt?.trim()).length,
    hreflang: page.hreflangTags,
    ogTitle: page.ogTitle,
    ogDescription: page.ogDescription,
  };
}

function parseScreenshot(dataUrl: string | null | undefined) {
  if (!dataUrl || dataUrl.length > MAX_SCREENSHOT_BASE64_CHARS) return null;
  const match = DATA_IMAGE_RE.exec(dataUrl);
  const mimeType = match?.[1];
  const data = match?.[2];
  if (!mimeType || !data) return null;
  return { mimeType, data, bytes: Math.floor((data.length * 3) / 4) };
}

export type ScrapePageInput = {
  url: string;
  query?: string;
  maxChars: number;
  parser?: PrebuiltParser;
  parserSort?: ParserSort;
  parserLimit?: number;
  screenshot?: ScreenshotArea;
  jsonSchema?: Record<string, unknown>;
  jsonInstructions?: string;
  includeHtml?: boolean;
  viewport?: { width: number; height: number };
};

function validateScrapeOptions(input: ScrapePageInput) {
  if (input.parserSort && input.parser !== "google-maps-reviews") {
    throw new AppError(
      "VALIDATION_ERROR",
      'parserSort is only supported with parser "google-maps-reviews".',
    );
  }
  if (
    input.parserLimit !== undefined &&
    (!input.parser || !LIMIT_PARSERS.has(input.parser))
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "parserLimit is only supported with google-maps-reviews and reddit-* parsers.",
    );
  }
  if (input.jsonInstructions && !input.jsonSchema) {
    throw new AppError(
      "VALIDATION_ERROR",
      "jsonInstructions requires jsonSchema.",
    );
  }
  if (
    input.jsonSchema &&
    JSON.stringify(input.jsonSchema).length > MAX_JSON_SCHEMA_BYTES
  ) {
    throw new AppError("VALIDATION_ERROR", "jsonSchema must be under 50 KB.");
  }
}

function buildScrapeBody(
  url: string,
  input: ScrapePageInput,
  isSiteParser: boolean,
  timeoutOpts: { milliseconds: number; behavior: string },
) {
  // Site-specific prebuilt parsers (Reddit, G2, app stores, Maps, Yelp,
  // Instagram, TikTok) read their source directly; skip HTML/Markdown unless
  // highlights, JSON extraction or the HTML itself were also requested.
  const readPageBody =
    !isSiteParser ||
    Boolean(input.query) ||
    Boolean(input.jsonSchema) ||
    Boolean(input.includeHtml);
  const formats: Record<string, boolean> = readPageBody
    ? {
        html: true,
        markdown: !input.query,
        highlights: Boolean(input.query),
        ...(input.parser && { parse: true }),
        ...(input.screenshot && { screenshot: true }),
        ...(input.jsonSchema && { json: true }),
      }
    : {
        parse: true,
        ...(input.screenshot && { screenshot: true }),
      };

  const body: Record<string, unknown> = { url, formats, timeoutOpts };
  // The HTML is read for the SEO tags; it costs nothing extra. Main content
  // only, so the Markdown starts at the article instead of navigation, unless
  // the caller asked for the whole page's HTML.
  const sharedParams = {
    ...(readPageBody && { mainContentOnly: !input.includeHtml }),
    ...(input.viewport && { viewport: input.viewport }),
  };
  if (Object.keys(sharedParams).length > 0) body.sharedParams = sharedParams;
  if (input.query) body.highlightsParams = { query: input.query };
  if (input.parser) {
    body.parseParams = {
      type: "prebuilt",
      parser: input.parser,
      ...(input.parserSort && { sort: input.parserSort }),
      ...(input.parserLimit !== undefined && {
        limit: Math.min(input.parserLimit, SCRAPE_PARSER_MAX_LIMIT),
      }),
    };
  }
  if (input.screenshot) {
    body.screenshotParams = { area: input.screenshot, format: "jpeg" };
  }
  if (input.jsonSchema) {
    body.jsonParams = {
      schema: input.jsonSchema,
      ...(input.jsonInstructions && { instructions: input.jsonInstructions }),
    };
  }
  return body;
}

export async function scrapePage(
  customer: BillingCustomerContext,
  input: ScrapePageInput,
) {
  validateScrapeOptions(input);
  const url = publicUrl(input.url);
  const isSiteParser = Boolean(
    input.parser && !PAGE_EXTRACTOR_PARSERS.has(input.parser),
  );
  const { timeoutMs, timeoutOpts } = deadline(45_000);
  const json = await meteredContextCall(
    customer,
    {
      path: "/web/scrape",
      method: "POST",
      timeoutMs,
      body: buildScrapeBody(url, input, isSiteParser, timeoutOpts),
    },
    contextPricing.scrape({
      query: input.query,
      hasJsonSchema: Boolean(input.jsonSchema),
    }),
    WEB_RESEARCH_ERROR.pageNotFound,
  );
  const data = parseContextResponse("/web/scrape", scrapeResponseSchema, json);
  const text = input.query
    ? data.highlights?.data?.join("\n\n…\n\n")
    : data.markdown?.data;
  const html = data.html?.data ?? null;
  const pageHtml = html === null ? null : truncateToBytes(html, MAX_HTML_BYTES);
  const parsed = data.parsed?.data ?? null;
  const extractedJson = data.json?.data ?? null;
  const screenshotImage = parseScreenshot(data.screenshot?.data);

  const nothingSucceeded =
    text == null &&
    html == null &&
    parsed == null &&
    extractedJson == null &&
    screenshotImage == null;
  if (nothingSucceeded || (isSiteParser && data.parsed?.success === false)) {
    const failed = isSiteParser
      ? data.parsed
      : input.query
        ? data.highlights
        : (data.markdown ?? data.json ?? data.screenshot ?? data.parsed);
    // Context answers 200 with each output's own failure.
    throw contextError(
      { status: 200, json: failed },
      "/web/scrape",
      WEB_RESEARCH_ERROR.pageNotFound,
    );
  }
  const content = clip(text ?? "", input.maxChars);
  return {
    page: {
      url,
      finalUrl: data.url,
      seo:
        pageHtml === null ? null : seoTags(pageHtml, data.url, data.metadata),
      content: content.text,
      contentTruncated: content.truncated,
      ...(input.parser && { parser: input.parser, parsed }),
      ...(input.includeHtml && {
        html: pageHtml,
        htmlTruncated: pageHtml !== html,
      }),
      ...(input.jsonSchema && {
        extractedJson,
        extractedJsonTruncated: Boolean(data.json?.isTruncated),
      }),
      ...(input.screenshot && {
        screenshot: screenshotImage
          ? {
              captured: true,
              mimeType: screenshotImage.mimeType,
              bytes: screenshotImage.bytes,
            }
          : { captured: false, mimeType: null, bytes: 0 },
      }),
    },
    screenshotImage,
  };
}
