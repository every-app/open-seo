import { MAX_ORGANIC_DEPTH } from "@/shared/rank-tracking";
import { z } from "zod";
import {
  SERP_ANALYSIS_DEPTH,
  type SerpLiveItem,
} from "@/server/lib/dataforseo";
import { buildCacheKey } from "@/server/lib/r2-cache";
import { mcpResponse } from "@/server/mcp/formatters";
import { creditsForProviderUsd } from "@/shared/billing";
import { buildProjectMeta, isHostedMcpClient } from "@/server/mcp/context";
import { serpSchema, type serpItemSchema } from "@/shared/mcp-contracts";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import {
  isSupportedLocationCode,
  LOCATIONS,
  resolveMarket,
} from "@/shared/keyword-locations";
import { AppError } from "@/server/lib/errors";
import { assertLocalResearchLocation } from "@/server/features/keywords/services/research/local-volume";
import { readSerps } from "@/server/features/keywords/services/research/serpReads";
import { toolErrorMessage } from "@/server/mcp/tool-error-message";
import {
  formatMcpTable,
  sectionTableBudget,
  truncatedCell,
  type McpTableColumn,
} from "@/server/mcp/table";
import {
  languageCodeSchema,
  locationCodeSchema,
  projectIdSchema,
} from "@/server/mcp/schemas";

type SerpItem = z.infer<typeof serpItemSchema>;

// A People Also Ask box keeps its questions in nested items. An answer is in
// the question's expanded element only when Google shows it on the page; an
// AI overview answer loads later and comes back without these fields.
const peopleAlsoAskSchema = z.object({
  items: z
    .array(
      z.object({
        title: z.string().nullish(),
        expanded_element: z
          .array(
            z.object({
              url: z.string().nullish(),
              domain: z.string().nullish(),
              description: z.string().nullish(),
            }),
          )
          .nullish(),
      }),
    )
    .nullish(),
});

/** Trims a SERP item to the essentials; a People Also Ask box gives a row per question. */
function toRows(item: SerpLiveItem): SerpItem[] {
  if (item.type === "people_also_ask") {
    const questions = peopleAlsoAskSchema.parse(item).items ?? [];
    return questions.map((question) => {
      const answer = question.expanded_element?.[0];
      return {
        type: item.type,
        position: null,
        title: question.title ?? null,
        url: answer?.url ?? null,
        domain: answer?.domain ?? null,
        description: answer?.description ?? null,
      };
    });
  }
  return [
    {
      type: item.type,
      position: item.type === "organic" ? (item.rank_group ?? null) : null,
      title: item.title ?? null,
      url: item.url ?? null,
      domain: item.domain ?? null,
      description: item.description ?? null,
    },
  ];
}

// `type` is load-bearing: the advanced SERP is a mixed list, so without it a
// featured_snippet or people_also_ask row reads as an unlabeled organic
// position. Snippets are trimmed so the prose column
// can't dominate the table — the full text stays in structuredContent.
const SERP_ITEM_COLUMNS: McpTableColumn<SerpItem>[] = [
  { header: "position", value: (item) => item.position },
  { header: "type", value: (item) => item.type },
  { header: "domain", value: (item) => item.domain },
  { header: "title", value: (item) => item.title },
  { header: "url", value: (item) => item.url },
  {
    header: "description",
    value: (item) => item.description,
    format: truncatedCell(120),
  },
];

const queryObjectSchema = z.object({
  keyword: z.string().min(1).describe("Search query to fetch the SERP for."),
  // Checked per query in resolveQueryLocation, so one bad code fails only its
  // own search and an ISO 3166 number is read as its DataForSEO code.
  locationCode: z
    .number()
    .int()
    .optional()
    .describe(locationCodeSchema.description ?? ""),
  languageCode: languageCodeSchema.optional(),
  locationName: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Optional city, county, or region inside the query's country, for a local SERP. Call search_serp_locations first and pass its locationName verbatim. Same price as a national SERP.",
    ),
  device: z
    .enum(["desktop", "mobile"])
    .optional()
    .describe(
      "Device to fetch the SERP for, default desktop. Use mobile to compare against a mobile rank tracker. Same price.",
    ),
});

const querySchema = z.union([
  z.string().min(1).describe("A search query, in the project's market."),
  queryObjectSchema,
]);

const QUERIES_ERROR =
  'Expected a list of 1 to 10 searches, each a keyword string or an object such as {"keyword": "crm for startups", "locationCode": 2826}.';

const inputSchema = {
  projectId: projectIdSchema,
  queries: z
    .array(querySchema, { error: QUERIES_ERROR })
    .min(1, { error: QUERIES_ERROR })
    .max(10, { error: QUERIES_ERROR })
    .describe(
      '1-10 queries, each a keyword string ("crm for startups") or an object with keyword and a market or device. Bulk-friendly: prefer this over multiple single-query calls.',
    ),
  depth: z
    .number()
    .int()
    .min(10)
    .max(MAX_ORGANIC_DEPTH)
    .multipleOf(10)
    .optional()
    .describe(
      "How many Google results to read per keyword — a multiple of 10 from 10 to 100, default 10 (page 1). A deeper search fetches all pages from the top and costs more. Only raise it when you need ranks past page 1.",
    ),
  finalUrls: z
    .boolean()
    .optional()
    .describe(
      "Set true to get each result's page URL instead of a google.com/goto redirect. The search then takes a few minutes instead of seconds: the first call starts it and answers that it is still running, and the same call again 2-3 minutes later returns the results at no extra charge. For a plain keyword, allow about 2 OpenSEO credits at depth 10 or 7 at depth 100.",
    ),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

// DataForSEO country codes are 2000 plus the ISO 3166 number (2840 is 840,
// the United States), and agents send the ISO number often. That one is read
// as the country it names, and the result says so.
function resolveQueryLocation(locationCode: number | undefined): {
  locationCode?: number;
  note?: string;
} {
  if (locationCode === undefined || isSupportedLocationCode(locationCode)) {
    return { locationCode };
  }
  const dataforseoCode = 2000 + locationCode;
  if (locationCode < 1000 && isSupportedLocationCode(dataforseoCode)) {
    return {
      locationCode: dataforseoCode,
      note: `locationCode ${locationCode} read as ${dataforseoCode} (${LOCATIONS[dataforseoCode]})`,
    };
  }
  throw new AppError(
    "VALIDATION_ERROR",
    `Unsupported location code ${locationCode}. Use a country code such as 2840 (United States) or 2826 (United Kingdom); for a city or region, pass locationName from search_serp_locations.`,
  );
}

export const getSerpResultsTool = {
  name: "get_serp_results",
  config: {
    title: "Get Google SERP results",
    description:
      "Get live Google organic search results for 1-10 keywords. Use it to see who ranks for a query, verify competitors, compare SERPs across keywords, or gather source URLs before content planning. Organic rows come in page order with `position` as a site's organic rank; non-organic SERP features may be grouped rather than interleaved depending on the upstream provider. A People Also Ask box gives one people_also_ask row per question, the question in `title`; its answer fills `description`, `url` and `domain` only when Google shows it on the page, which is rare. Allow 10-30 seconds for a fresh search. `url` can be a google.com/goto redirect that a plain fetch won't follow; `domain` is the reliable field, and finalUrls returns the page URLs for a job that can wait a few minutes. Without finalUrls, a plain keyword costs about 2–4 OpenSEO credits at depth 10 or 9–14 at depth 100, depending on the provider. Search operators such as site: can cost more. Repeating the same call within 12 hours returns the same results at no charge, so if a response is lost or a keyword is still running, wait a minute and repeat it. Per-keyword errors don't fail the batch. For a site's position over time, use get_rank_tracker or get_search_console_performance.",
    inputSchema,
    outputSchema: serpSchema,
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: Args, context) => {
    const depth = args.depth ?? SERP_ANALYSIS_DEPTH;
    const lookups = await Promise.all(
      args.queries.map(async (query) => {
        const q: z.infer<typeof queryObjectSchema> =
          typeof query === "string" ? { keyword: query } : query;
        try {
          const location = resolveQueryLocation(q.locationCode);
          const market = resolveMarket(
            { ...q, locationCode: location.locationCode },
            context.project,
          );
          const device = q.device ?? "desktop";
          if (q.locationName) {
            await assertLocalResearchLocation(
              market.locationCode,
              q.locationName,
            );
          }
          return {
            ok: true as const,
            keyword: q.keyword,
            note: location.note,
            scope: { ...market, locationName: q.locationName, device },
            query: {
              keyword: q.keyword,
              ...market,
              locationName: q.locationName,
              depth,
              device,
              finalUrls: args.finalUrls,
            },
            receiptKey: await buildCacheKey("mcp:serp-reads", {
              organizationId: context.billing.organizationId,
              projectId: args.projectId,
              keyword: q.keyword,
              ...market,
              locationName: q.locationName,
              depth,
              device,
              // Only when set, so a call without it keeps its receipt key.
              ...(args.finalUrls && { finalUrls: true }),
            }),
          };
        } catch (error) {
          return { ok: false as const, keyword: q.keyword, error };
        }
      }),
    );

    const requests = lookups.flatMap((lookup) => (lookup.ok ? [lookup] : []));
    // The providers report their costs before the background balance update.
    // Only fresh billable calls contribute, including a paid task still processing.
    let credits = 0;
    const outcomes = await readSerps(context.billing, requests, (costUsd) => {
      credits += creditsForProviderUsd(costUsd);
    });
    const hosted = isHostedMcpClient(context.auth);

    const results = lookups.map((lookup) => {
      if (!lookup.ok) {
        return {
          keyword: lookup.keyword,
          ok: false as const,
          error: toolErrorMessage(lookup.error),
        };
      }
      const outcome = outcomes[requests.indexOf(lookup)];
      if (outcome.status === "failed") {
        return {
          keyword: lookup.keyword,
          ok: false as const,
          error: toolErrorMessage(outcome.error),
        };
      }
      if (outcome.status === "processing") {
        return {
          keyword: lookup.keyword,
          ok: false as const,
          error: args.finalUrls
            ? "Reading final URLs takes a few minutes. Call get_serp_results again with the same arguments in 2-3 minutes to collect this search at no extra charge."
            : "This search is still running. Call get_serp_results again with the same arguments in about a minute to collect it at no extra charge.",
        };
      }
      return {
        keyword: lookup.keyword,
        ok: true as const,
        items: outcome.items.flatMap(toRows),
        ...lookup.scope,
        ...(lookup.note && { adjusted: lookup.note }),
      };
    });

    const okCount = results.filter((r) => r.ok).length;
    // One budget for the whole response: ten queries split it, so a 10 × depth
    // 100 call can't render 300k characters of text.
    const budget = sectionTableBudget(results.length);
    const text =
      results
        .map((r) => {
          if (!r.ok) {
            return `"${r.keyword}": FAILED — ${r.error}`;
          }
          const adjusted = r.adjusted ? `; ${r.adjusted}` : "";
          if (r.items.length === 0) {
            return `"${r.keyword}" (0 results${adjusted})`;
          }
          return `"${r.keyword}" (${r.items.length} results${adjusted}):\n${formatMcpTable(r.items, SERP_ITEM_COLUMNS, budget)}`;
        })
        .join("\n\n") +
      `\n\n${okCount} of ${results.length} queries succeeded.`;

    return mcpResponse({
      text: hosted
        ? `This request used ${credits} ${credits === 1 ? "credit" : "credits"}.\n\n${text}`
        : text,
      meta: {
        ...buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/keywords`,
        ),
        creditsCharged: hosted ? credits : undefined,
      },
      structuredContent: { results },
    });
  }),
};
