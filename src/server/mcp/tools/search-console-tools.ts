/* eslint-disable max-lines */
import { z } from "zod";
import { searchConsoleSchema } from "@/shared/mcp-contracts";
import { pageMetadataText, savedPageMetadata } from "./page-metadata";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import {
  formatMcpTable,
  percentCell,
  positionCell,
  type McpTableColumn,
} from "@/server/mcp/table";
import { projectIdSchema } from "@/server/mcp/schemas";
import { buildConnectGscUrl } from "@/server/mcp/urls";
import { getGoogleAccessMode } from "@/server/features/google/googleAccess";
import { hasGoogleOAuthConfig } from "@/server/features/google/oauth-config";
import { GscService } from "@/server/features/gsc/services/GscService";
import {
  GSC_API_MAX_ROW_LIMIT,
  GSC_DATE_RANGES,
  GSC_DEFAULT_ROW_LIMIT,
  GSC_DIMENSIONS,
  GSC_FILTER_OPERATORS,
  GSC_GENERATIVE_AI_TYPES,
  GSC_MAX_ROW_LIMIT,
  GSC_SEARCH_SCOPES,
  GSC_SEARCH_TYPES,
  type GscPerformanceInput,
} from "@/server/features/gsc/searchAnalytics";
import {
  GSC_API_DISABLED_MESSAGE,
  GscApiError,
  GscNotConnectedError,
  GscTokenError,
} from "@/server/lib/gscErrors";
import {
  GSC_BRANDED_CLASSIFICATIONS,
  GSC_SELF_HOSTED_SETUP_DOCS_URL,
} from "@/shared/gsc";

type GscPerfRow = {
  keys?: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position?: number;
};

const GSC_PERF_COLUMNS: McpTableColumn<GscPerfRow>[] = [
  { header: "key", value: (row) => row.keys?.join(" / ") ?? "(total)" },
  { header: "clicks", value: (row) => row.clicks },
  { header: "impressions", value: (row) => row.impressions },
  { header: "CTR", value: (row) => row.ctr, format: percentCell },
  { header: "position", value: (row) => row.position, format: positionCell },
];

type ProjectAuthContext = {
  auth: { organizationId: string };
  baseUrl: string;
};

/** Self-hosted GSC requires the operator to provide a Google OAuth client and
 *  BETTER_AUTH_SECRET. Return this setup nudge before attempting a token lookup
 *  when either is missing. */
async function missingSelfHostedGoogleClientResponse(
  context: ProjectAuthContext,
  projectId: string,
) {
  if (await hasGoogleOAuthConfig()) return null;

  if ((await getGoogleAccessMode()) === "gateway") {
    return mcpResponse({
      text: "Google isn't set up in Every App yet. An owner or admin adds it once: create a Google OAuth client with the redirect URI https://<your gateway>/connect/google-workspace/callback, then paste it in Every App under Manage workspace → Providers, or run `pnpm everyapp secret set GOOGLE_WORKSPACE_CLIENT_ID GOOGLE_WORKSPACE_CLIENT_SECRET` (guide: https://everyapp.com/docs/providers/google#connect-accounts). Then connect Search Console from the project's settings page.",
      meta: buildProjectMeta(context, projectId),
      structuredContent: {
        ok: false,
        connected: false,
        reason: "gsc_oauth_not_configured",
      },
    });
  }

  return mcpResponse({
    text: `This self-hosted OpenSEO deployment is not configured for Search Console yet. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and BETTER_AUTH_SECRET, then reconnect Search Console from the project's settings page. Setup docs: ${GSC_SELF_HOSTED_SETUP_DOCS_URL}`,
    meta: buildProjectMeta(context, projectId),
    structuredContent: {
      ok: false,
      connected: false,
      reason: "gsc_oauth_not_configured",
      setupDocsUrl: GSC_SELF_HOSTED_SETUP_DOCS_URL,
    },
  });
}

function invalidRequest(
  meta: ReturnType<typeof buildProjectMeta>,
  message: string,
) {
  return mcpResponse({
    text: message,
    meta,
    structuredContent: { ok: false, reason: "invalid_request" },
  });
}

function describeGscError(error: unknown): string {
  if (error instanceof GscNotConnectedError) {
    return "Search Console is not connected for this project.";
  }
  if (error instanceof GscTokenError) {
    return "The Search Console connection has expired or was revoked. Reconnect it to continue.";
  }
  if (error instanceof GscApiError) {
    return error.apiDisabled
      ? `${GSC_API_DISABLED_MESSAGE} Setup docs: ${GSC_SELF_HOSTED_SETUP_DOCS_URL}`
      : error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

// ---------------------------------------------------------------------------
// get_search_console_performance
// ---------------------------------------------------------------------------

type MetricFilter = {
  minPosition?: number;
  maxPosition?: number;
  minImpressions?: number;
};

function pickMetricFilter(args: MetricFilter): MetricFilter | null {
  const { minPosition, maxPosition, minImpressions } = args;
  if (
    minPosition === undefined &&
    maxPosition === undefined &&
    minImpressions === undefined
  ) {
    return null;
  }
  return { minPosition, maxPosition, minImpressions };
}

// Rows without a position (discover/googleNews) never match a position bound.
function matchesMetricFilter(row: GscPerfRow, filter: MetricFilter): boolean {
  if (
    filter.minImpressions !== undefined &&
    row.impressions < filter.minImpressions
  ) {
    return false;
  }
  if (filter.minPosition !== undefined) {
    if (row.position === undefined || row.position < filter.minPosition)
      return false;
  }
  if (filter.maxPosition !== undefined) {
    if (row.position === undefined || row.position > filter.maxPosition)
      return false;
  }
  return true;
}

// Google returns full-precision floats (0.041237113402061855); four decimals of
// CTR and one of position is all anyone reads and trims ~40 bytes per row.
function roundMetrics<T extends GscPerfRow>(row: T): T {
  return {
    ...row,
    ctr: Math.round(row.ctr * 10_000) / 10_000,
    ...(row.position === undefined
      ? {}
      : { position: Math.round(row.position * 10) / 10 }),
  };
}

const filterSchema = z.object({
  dimension: z.enum(GSC_DIMENSIONS),
  operator: z.enum(GSC_FILTER_OPERATORS).default("equals"),
  expression: z.string().min(1),
});

// Most rejections of this field are its shape (a bare string, an empty or long
// list), so the message spells out the shape and the values in one go.
const GSC_DIMENSIONS_ERROR = `Expected a list of 1 to 4 of ${GSC_DIMENSIONS.join(", ")}, e.g. ["query", "page"].`;

const perfInputSchema = {
  projectId: projectIdSchema,
  dimensions: z
    .array(z.enum(GSC_DIMENSIONS), { error: GSC_DIMENSIONS_ERROR })
    .min(1, { error: GSC_DIMENSIONS_ERROR })
    .max(4, { error: GSC_DIMENSIONS_ERROR })
    .optional()
    .describe(
      "Group rows by these dimensions. Default ['query']. Use ['page'] for top pages, ['query','page'] to map queries to pages / spot cannibalization, ['date'] for a time series, ['brandedClassification'] for Google's branded vs non-branded split.",
    ),
  dateRange: z
    .enum(GSC_DATE_RANGES)
    .optional()
    .describe(
      "Convenience window (default last_28_days). End is set ~3 days back for GSC data lag. Ignored if startDate+endDate are given. Max lookback is 16 months.",
    ),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe("Explicit start (YYYY-MM-DD, Pacific Time). Use with endDate."),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe("Explicit end (YYYY-MM-DD, Pacific Time). Use with startDate."),
  filters: z
    .array(filterSchema)
    .max(5)
    .optional()
    .describe(
      "AND-combined filters. To get the queries for one page: [{dimension:'page',operator:'equals',expression:'https://example.com/post'}] with dimensions ['query']. For branded or non-branded queries only: {dimension:'brandedClassification',operator:'equals',expression:'BRANDED' or 'NON_BRANDED'}; Google can't combine that with a query filter.",
    ),
  rowLimit: z
    .number()
    .int()
    .min(1)
    .max(GSC_MAX_ROW_LIMIT)
    .optional()
    .describe(
      `Rows per call (default ${GSC_DEFAULT_ROW_LIMIT}, max ${GSC_MAX_ROW_LIMIT}). GSC sorts by clicks desc; paginate with startRow when hasMore is true.`,
    ),
  startRow: z.number().int().min(0).optional().describe("Pagination offset."),
  minPosition: z
    .number()
    .min(1)
    .optional()
    .describe(
      "Keep rows with average position >= this. For 'striking distance' queries use minPosition 5, maxPosition 20, minImpressions 50.",
    ),
  maxPosition: z
    .number()
    .min(1)
    .optional()
    .describe("Keep rows with average position <= this."),
  minImpressions: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Keep rows with at least this many impressions."),
  type: z
    .enum(GSC_SEARCH_TYPES)
    .optional()
    .describe(
      "Search type (default web). webMultimodal: searches made with an image; pass dimensions such as ['page'] because it can't group or filter by query.",
    ),
  scope: z
    .enum(GSC_SEARCH_SCOPES)
    .optional()
    .describe(
      "Performance scope: 'overall' (default, includes generative AI) or 'generativeAi' (AI Overviews, AI Mode in Search, or Discover AI features only). Supported when type is 'web', 'webMultimodal', or 'discover'. Starts 2026-05-18; omits position and query/brandedClassification breakdowns (defaults dimensions to ['page']).",
    ),
  dataState: z
    .enum(["all", "final"])
    .optional()
    .describe("'all' (default) includes fresh/incomplete recent data."),
} as const;

type PerfArgs = z.infer<z.ZodObject<typeof perfInputSchema>>;

const GENERATIVE_AI_UNSUPPORTED_DIMENSIONS = new Set([
  "query",
  "brandedClassification",
  "searchAppearance",
]);

function validatePerformanceArgs(args: PerfArgs): string | null {
  // GSC rejects searchAppearance combined with any other dimension.
  if (
    args.dimensions &&
    args.dimensions.includes("searchAppearance") &&
    args.dimensions.length > 1
  ) {
    return "searchAppearance must be the only dimension when used.";
  }
  const brandFilters =
    args.filters?.filter(
      (filter) => filter.dimension === "brandedClassification",
    ) ?? [];
  if (
    brandFilters.some(
      (filter) =>
        filter.operator !== "equals" ||
        !GSC_BRANDED_CLASSIFICATIONS.some(
          (value) => value === filter.expression,
        ),
    )
  ) {
    return "Filter brandedClassification with operator 'equals' and expression 'BRANDED' or 'NON_BRANDED'.";
  }
  if (
    (brandFilters.length > 0 ||
      args.dimensions?.includes("brandedClassification")) &&
    args.filters?.some((filter) => filter.dimension === "query")
  ) {
    return "Google can't combine brandedClassification with a query filter in one request. Drop one of them.";
  }
  if (args.scope === "generativeAi") {
    const type = args.type ?? "web";
    if (!GSC_GENERATIVE_AI_TYPES.some((allowed) => allowed === type)) {
      return "scope 'generativeAi' is only supported when type is 'web', 'webMultimodal', or 'discover'.";
    }
    if (
      args.dimensions?.some((d) =>
        GENERATIVE_AI_UNSUPPORTED_DIMENSIONS.has(d),
      ) ||
      args.filters?.some((f) =>
        GENERATIVE_AI_UNSUPPORTED_DIMENSIONS.has(f.dimension),
      )
    ) {
      return "scope 'generativeAi' does not report queries, brandedClassification, or searchAppearance. Group or filter by page, country, device (Search only), or date.";
    }
    if (args.minPosition !== undefined || args.maxPosition !== undefined) {
      return "Google omits average position for scope 'generativeAi', so minPosition and maxPosition cannot be used.";
    }
    if (
      type === "discover" &&
      (args.dimensions?.includes("device") ||
        args.filters?.some((f) => f.dimension === "device"))
    ) {
      return "Discover does not support the device dimension or filter.";
    }
  }
  // A half-specified explicit range would silently fall back to a default window.
  if (Boolean(args.startDate) !== Boolean(args.endDate)) {
    return "Provide both startDate and endDate, or neither (use dateRange instead).";
  }
  return null;
}

export const getSearchConsolePerformanceTool = {
  name: "get_search_console_performance",
  config: {
    title: "Get Google Search Console performance",
    description:
      "Get Google Search Console performance for the project's connected property (website, domain, or verified YouTube/Instagram/TikTok/X platform property): clicks, impressions, CTR, and average position by query, page, country, device, date, or brandedClassification. This is first-party data: use it for what already ranks, near-ranking queries, and pages with real demand. Use minPosition, maxPosition, and minImpressions instead of fetching everything: Google can't filter by position, so they are applied server-side over the top 25,000 rows by clicks. ctr is a 0-1 fraction; position is a 1-based average, omitted for type 'discover' or 'googleNews', or when scope is 'generativeAi', because Google does not report it there. Set scope to 'generativeAi' (with type 'web', 'webMultimodal', or 'discover') for AI Overviews, AI Mode, and Discover generative AI clicks, impressions, and CTR (history starts 2026-05-18; supports page, country, device for Search, and date — no query, brandedClassification, or position). Type 'webMultimodal' is searches made with an image (Google Lens, Circle to Search, image uploads, Chrome's 'Search this image'); it has no query data, so group it by page, country, device, date, or searchAppearance. Dates are Pacific Time, and the last ~3 days may be incomplete. Google's branded classification starts on 2026-02-21 and covers only top-level properties with enough traffic; for other properties it returns no rows. Reads only the project's connected Search Console property. Uses no credits. For a page's index status, use inspect_urls.",
    inputSchema: perfInputSchema,
    outputSchema: searchConsoleSchema,
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: PerfArgs, context) => {
    const blocked = await missingSelfHostedGoogleClientResponse(
      context,
      args.projectId,
    );
    if (blocked) return blocked;

    const connectUrl = buildConnectGscUrl(context.baseUrl, args.projectId);
    const meta = buildProjectMeta(
      context,
      args.projectId,
      `/p/${args.projectId}/search-performance`,
    );

    const validationError = validatePerformanceArgs(args);
    if (validationError) return invalidRequest(meta, validationError);

    try {
      const requestedLimit = args.rowLimit ?? GSC_DEFAULT_ROW_LIMIT;
      const metricFilter = pickMetricFilter(args);
      // Google can't filter by position or impressions and sorts by clicks, so
      // with a metric filter we fetch its largest page (where the low-click
      // matches live) and filter here; fetched == returned otherwise.
      const fetchLimit = metricFilter ? GSC_API_MAX_ROW_LIMIT : requestedLimit;
      const result = await GscService.getPerformance({
        projectId: args.projectId,
        dimensions: args.dimensions,
        dateRange: args.dateRange,
        startDate: args.startDate,
        endDate: args.endDate,
        filters: args.filters,
        rowLimit: fetchLimit,
        startRow: args.startRow,
        type: args.type,
        scope: args.scope,
        dataState: args.dataState,
      } satisfies GscPerformanceInput);
      const dimensions = result.request.dimensions ?? ["query"];
      const startRow = result.request.startRow ?? 0;
      const fetched = result.rows;
      const kept = metricFilter
        ? fetched.filter((row) => matchesMetricFilter(row, metricFilter))
        : fetched;
      const rows = kept.slice(0, requestedLimit).map(roundMetrics);
      const pageIndex = dimensions.indexOf("page");
      const pages =
        pageIndex < 0
          ? []
          : await savedPageMetadata(
              args.projectId,
              rows.flatMap((row) => row.keys?.[pageIndex] ?? []),
            );
      // Pagination stays in Google's row space: the next page starts right after
      // the last row we returned (which may be well past rows.length when a
      // metric filter dropped rows before it).
      const lastReturned = kept[rows.length - 1];
      const truncated = kept.length > rows.length;
      const hasMore = truncated || fetched.length >= fetchLimit;
      const nextStartRow =
        truncated && lastReturned
          ? startRow + fetched.indexOf(lastReturned) + 1
          : startRow + fetched.length;

      const filterText = metricFilter
        ? ` · filtered ${fetched.length} rows → ${kept.length}`
        : "";
      const scopeText =
        result.request.scope === "generativeAi" ? " · generativeAi" : "";
      const header =
        `${result.siteUrl}${scopeText} · ${dimensions.join("+")} · ${result.request.startDate}→${result.request.endDate} · ` +
        `${rows.length} row${rows.length === 1 ? "" : "s"}${filterText}${hasMore ? ` (more available — call again with startRow=${nextStartRow})` : ""}`;
      const text =
        rows.length > 0
          ? `${header}${pageMetadataText(pages)}\n${formatMcpTable(rows, GSC_PERF_COLUMNS)}`
          : `${header}\nNo rows for this query/date range.`;

      return mcpResponse({
        text,
        meta,
        structuredContent: {
          ok: true,
          ...(pages.length && { pages }),
          siteUrl: result.siteUrl,
          ...(result.request.scope ? { scope: result.request.scope } : {}),
          startDate: result.request.startDate,
          endDate: result.request.endDate,
          dimensions,
          rowCount: rows.length,
          rows,
          hasMore,
          nextStartRow: hasMore ? nextStartRow : undefined,
        },
      });
    } catch (error) {
      // Google rejects generativeAi or webMultimodal requests with unsupported
      // combinations with a bare 400; explain how to fix it instead of a reconnect link.
      if (
        args.scope === "generativeAi" &&
        error instanceof GscApiError &&
        error.status === 400
      ) {
        return invalidRequest(
          meta,
          `Google rejected this generativeAi request. Generative AI performance supports type 'web', 'webMultimodal', or 'discover' and dimensions page, country, device (Search only), or date (no query, brandedClassification, or position). ${error.message}`,
        );
      }
      if (
        args.type === "webMultimodal" &&
        error instanceof GscApiError &&
        error.status === 400
      ) {
        return invalidRequest(
          meta,
          `Google rejected this webMultimodal request. Web multimodal has no query data: pass dimensions without 'query' (for example ['page']; the default is ['query']), drop any 'query' filter, and leave dataState unset or 'all'. ${error.message}`,
        );
      }
      const isNotConnected = error instanceof GscNotConnectedError;
      const apiDisabled = error instanceof GscApiError && error.apiDisabled;
      return mcpResponse({
        text: `${describeGscError(error)}${isNotConnected ? ` Connect it here: ${connectUrl}` : apiDisabled ? "" : ` (reconnect at ${connectUrl})`}`,
        meta,
        structuredContent: {
          ok: false,
          reason: isNotConnected ? "not_connected" : "api_error",
          connectionRequired: isNotConnected || error instanceof GscTokenError,
          connectUrl,
        },
      });
    }
  }),
};

// ---------------------------------------------------------------------------
// inspect_urls
// ---------------------------------------------------------------------------

const INSPECT_LIST_PREVIEW = 2;

type UrlInspection = Awaited<
  ReturnType<typeof GscService.inspectUrls>
>["results"][number];

/** Join `label: value` pairs into one compact line, dropping pairs Google
 *  didn't report. Returns undefined when nothing survives, so the caller can
 *  skip the line entirely instead of printing empty labels. */
function detailLine(pairs: [string, string | undefined][]): string | undefined {
  const rendered = pairs
    .filter((pair): pair is [string, string] => Boolean(pair[1]))
    .map(([label, value]) => `${label}: ${value}`);
  return rendered.length > 0 ? rendered.join(" · ") : undefined;
}

/** Show the first couple of URLs plus a count so sitemap/referrer lists can't
 *  dominate the block (the full arrays stay in structuredContent). */
function listPreview(values: string[] | undefined): string | undefined {
  if (!values || values.length === 0) return undefined;
  const shown = values.slice(0, INSPECT_LIST_PREVIEW).join(", ");
  const rest = values.length - INSPECT_LIST_PREVIEW;
  return rest > 0 ? `${values.length} (${shown}, +${rest} more)` : shown;
}

/** A Google-selected canonical that differs from the declared one is the usual
 *  answer to "why isn't my page indexed?", so call the mismatch out. */
function canonicalSummary(
  google: string | undefined,
  user: string | undefined,
): string | undefined {
  if (google && user) {
    return google === user
      ? `${google} (declared canonical matches)`
      : `MISMATCH — Google selected ${google}, page declares ${user}`;
  }
  if (google) return `Google selected ${google} (no declared canonical)`;
  if (user) return `page declares ${user}`;
  return undefined;
}

/** One block per inspected URL: the headline verdict plus the fields an SEO
 *  acts on. Issue lists stay in structuredContent; sitemaps and referring
 *  URLs are previewed. */
function inspectionBlock(inspection: UrlInspection): string {
  if (inspection.error) return `${inspection.url} — error: ${inspection.error}`;
  if (!inspection.result) {
    return `${inspection.url} — no inspection result returned.`;
  }

  const index = inspection.result.indexStatusResult;
  const headline = `${inspection.url} — ${index?.verdict ?? "UNKNOWN"}: ${index?.coverageState ?? "no coverage state reported"}`;
  const lines = [
    detailLine([
      ["robots.txt", index?.robotsTxtState],
      ["indexing", index?.indexingState],
      ["page fetch", index?.pageFetchState],
    ]),
    detailLine([
      ["last crawl", index?.lastCrawlTime],
      ["crawled as", index?.crawledAs],
    ]),
    detailLine([
      [
        "canonical",
        canonicalSummary(index?.googleCanonical, index?.userCanonical),
      ],
    ]),
    detailLine([
      ["mobile usability", inspection.result.mobileUsabilityResult?.verdict],
      ["rich results", inspection.result.richResultsResult?.verdict],
    ]),
    detailLine([
      ["sitemaps", listPreview(index?.sitemap)],
      ["referring URLs", listPreview(index?.referringUrls)],
    ]),
    detailLine([["details", inspection.result.inspectionResultLink]]),
  ].filter((line) => line !== undefined);

  return [headline, ...lines.map((line) => `  ${line}`)].join("\n");
}

const inspectInputSchema = {
  projectId: projectIdSchema,
  urls: z
    .array(z.string().url())
    .min(1)
    .max(10)
    .describe(
      "1–10 absolute URLs to inspect. Each must belong to the connected property.",
    ),
  languageCode: z
    .string()
    .optional()
    .describe("BCP-47 language for the inspection result (e.g. 'en-US')."),
} as const;

type InspectArgs = z.infer<z.ZodObject<typeof inspectInputSchema>>;

export const inspectUrlsTool = {
  name: "inspect_urls",
  config: {
    title: "Inspect URLs in Google Search Console",
    description:
      "Check whether Google has indexed up to 10 pages, and why not: index and coverage state, last crawl time, the canonical Google selected versus the declared one, and mobile and rich-results verdicts. Use it to answer 'is this page indexed? why not?'. It reads Search Console's existing index status and does not run a live crawl. Each URL must belong to the project's connected website or domain Search Console property (not supported on social/video platform properties). Uses no credits. For clicks, impressions, and positions, use get_search_console_performance.",
    inputSchema: inspectInputSchema,
    outputSchema: z.looseObject({
      ok: z.boolean(),
      reason: z.string().optional(),
      connectUrl: z.string().optional(),
      setupDocsUrl: z.string().optional(),
      siteUrl: z.string().optional(),
      results: z
        .array(
          z
            .object({
              url: z.string(),
              result: z.unknown().nullable().optional(),
              error: z.string().optional(),
            })
            .passthrough(),
        )
        .optional(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: InspectArgs, context) => {
    const blocked = await missingSelfHostedGoogleClientResponse(
      context,
      args.projectId,
    );
    if (blocked) return blocked;

    const connectUrl = buildConnectGscUrl(context.baseUrl, args.projectId);
    const meta = buildProjectMeta(
      context,
      args.projectId,
      `/p/${args.projectId}/settings/integrations`,
    );

    try {
      const { siteUrl, results } = await GscService.inspectUrls({
        projectId: args.projectId,
        urls: args.urls,
        languageCode: args.languageCode,
      });

      const blocks = results.map(inspectionBlock);
      const text =
        `${siteUrl} · inspected ${results.length} URL${results.length === 1 ? "" : "s"}\n\n` +
        blocks.join("\n\n");

      return mcpResponse({
        text,
        meta,
        structuredContent: { ok: true, siteUrl, results },
      });
    } catch (error) {
      const isNotConnected = error instanceof GscNotConnectedError;
      const apiDisabled = error instanceof GscApiError && error.apiDisabled;
      return mcpResponse({
        text: `${describeGscError(error)}${isNotConnected ? ` Connect it here: ${connectUrl}` : apiDisabled ? "" : ` (reconnect at ${connectUrl})`}`,
        meta,
        structuredContent: {
          ok: false,
          reason: isNotConnected ? "not_connected" : "api_error",
          connectUrl,
        },
      });
    }
  }),
};
