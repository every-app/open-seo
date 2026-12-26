/* eslint-disable max-lines */
import { z } from "zod";
import { unpaidMapListings } from "@/server/features/local-seo/mapListings";
import {
  DistanceUnit,
  distanceUnitForMarket,
  formatDistance,
} from "@/shared/distance-unit";
import {
  buildLocalGrid,
  localGridZoom,
  LOCAL_RANK_DEPTH,
} from "@/shared/local-seo";
import {
  createDataforseoClient,
  fetchBusinessDataTaskResult,
  fetchBusinessListingsCategories,
  fetchLocalSerpTaskResult,
  type BusinessTaskEndpoint,
  type BusinessTaskOutcome,
  type LocalSerpTaskOutcome,
} from "@/server/lib/dataforseo";
import { DistanceUnitService } from "@/server/auth/distance-unit";
import { AppError } from "@/server/lib/errors";
import {
  buildCacheKey,
  getCached,
  getCachedStrict,
  setCached,
} from "@/server/lib/r2-cache";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import {
  languageCodeSchema,
  locationCodeSchema,
  projectIdSchema,
} from "@/server/mcp/schemas";
import {
  formatMcpCell,
  formatMcpTable,
  readPath,
  truncatedCell,
  type McpTableColumn,
} from "@/server/mcp/table";
import {
  businessDataNearSchema,
  businessIdentifierInputSchema,
  businessIdentifierKeyword,
  formatBusinessDataCoordinate,
  formatCoordinate,
  formatLocalSerpCoordinate,
  pickRowFields,
  resolveBusinessIdentifier,
} from "@/server/mcp/tools/local-seo-shared";

// ---------------------------------------------------------------------------
// Shared plumbing
// ---------------------------------------------------------------------------

type BusinessLocationArgs = {
  near?: z.infer<typeof businessDataNearSchema>;
  locationCode?: number;
  languageCode?: string;
};

/** Coordinate when `near` is supplied, otherwise the project's market. */
function resolveBusinessLocation(
  args: BusinessLocationArgs,
  project: { locationCode: number; languageCode: string },
) {
  return {
    locationCoordinate: args.near
      ? formatBusinessDataCoordinate(args.near)
      : undefined,
    locationCode: args.near
      ? undefined
      : (args.locationCode ?? project.locationCode),
    languageCode: args.languageCode ?? project.languageCode,
  };
}

const businessLocationInputSchema = {
  near: businessDataNearSchema.optional(),
  locationCode: locationCodeSchema
    .optional()
    .describe(
      "DataForSEO location code. Ignored when `near` is set; otherwise defaults to the project's market.",
    ),
  languageCode: languageCodeSchema.optional(),
} as const;

// DataForSEO queues these tasks; high priority normally settles them inside the
// poll window, and the tool hands back a resumable taskId when it doesn't.
const TASK_POLL_ATTEMPTS = 6;
const TASK_POLL_INTERVAL_MS = 4000;

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pollBusinessTask(
  input: { endpoint: BusinessTaskEndpoint; taskId: string },
  publicTaskId: string,
): Promise<BusinessTaskOutcome> {
  try {
    for (let attempt = 0; attempt < TASK_POLL_ATTEMPTS; attempt++) {
      if (attempt > 0) await wait(TASK_POLL_INTERVAL_MS);
      const outcome = await fetchBusinessDataTaskResult(input);
      if (outcome.status === "completed") return outcome;
    }
    return { status: "pending", result: null };
  } catch (error) {
    // The task was already paid for at post; don't let a collection failure
    // discard the only handle to it.
    if (error instanceof AppError) {
      throw new AppError(
        error.code,
        `${error.message} The queued task is still collectable — call again with taskId "${publicTaskId}" at no extra cost.`,
      );
    }
    throw error;
  }
}

function readString(source: unknown, key: string): string | null {
  const value = readPath(source, key);
  return typeof value === "string" ? value : null;
}

function resultItems(result: Record<string, unknown> | null): unknown[] {
  const items = result?.items;
  return Array.isArray(items) ? items : [];
}

// ---------------------------------------------------------------------------
// get_business_profile
// ---------------------------------------------------------------------------

const getBusinessProfileInputSchema = {
  projectId: projectIdSchema,
  ...businessIdentifierInputSchema,
  ...businessLocationInputSchema,
} as const;

type GetBusinessProfileArgs = z.infer<
  z.ZodObject<typeof getBusinessProfileInputSchema>
>;

const WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

function formatClock(span: unknown, key: "open" | "close"): string {
  const hour = readPath(span, key, "hour");
  const minute = readPath(span, key, "minute");
  if (typeof hour !== "number") return "?";
  const minutes = typeof minute === "number" ? minute : 0;
  return `${String(hour).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function formatTimetable(profile: Record<string, unknown>): string {
  const timetable = readPath(profile, "work_time", "work_hours", "timetable");
  if (timetable == null) return "—";
  const days = WEEKDAYS.map((day) => {
    const spans = readPath(timetable, day);
    if (!Array.isArray(spans) || spans.length === 0) {
      return `${day.slice(0, 3)} closed`;
    }
    const hours = spans
      .map(
        (span) => `${formatClock(span, "open")}-${formatClock(span, "close")}`,
      )
      .join(",");
    return `${day.slice(0, 3)} ${hours}`;
  });
  return days.join(" | ");
}

function formatRatingDistribution(profile: Record<string, unknown>): string {
  const distribution = readPath(profile, "rating_distribution");
  if (distribution == null) return "—";
  const stars = [5, 4, 3, 2, 1].map((star) => {
    const count = readPath(distribution, String(star));
    return `${star}★ ${typeof count === "number" ? count : 0}`;
  });
  return stars.join(", ");
}

function formatProfileText(profile: Record<string, unknown>): string {
  const additional = readPath(profile, "additional_categories");
  const category = formatMcpCell(readPath(profile, "category"));
  const lines: Array<[string, string]> = [
    ["title", formatMcpCell(readPath(profile, "title"))],
    [
      "category",
      Array.isArray(additional) && additional.length > 0
        ? `${category} (+ ${additional.map(formatMcpCell).join(", ")})`
        : category,
    ],
    [
      "rating",
      `${formatMcpCell(readPath(profile, "rating", "value"))} from ${formatMcpCell(readPath(profile, "rating", "votes_count"))} reviews`,
    ],
    ["rating breakdown", formatRatingDistribution(profile)],
    ["address", formatMcpCell(readPath(profile, "address"))],
    ["phone", formatMcpCell(readPath(profile, "phone"))],
    ["website", formatMcpCell(readPath(profile, "url"))],
    ["domain", formatMcpCell(readPath(profile, "domain"))],
    ["claimed", formatMcpCell(readPath(profile, "is_claimed"))],
    [
      "status now",
      formatMcpCell(
        readPath(profile, "work_time", "work_hours", "current_status"),
      ),
    ],
    ["hours", formatTimetable(profile)],
    ["photos", formatMcpCell(readPath(profile, "total_photos"))],
    ["cid", formatMcpCell(readPath(profile, "cid"))],
    ["place_id", formatMcpCell(readPath(profile, "place_id"))],
    ["check_url", formatMcpCell(readPath(profile, "check_url"))],
  ];
  return lines.map(([label, value]) => `- ${label}: ${value}`).join("\n");
}

export const getBusinessProfileTool = {
  name: "get_business_profile",
  config: {
    title: "Get business profile",
    description:
      "Get one Google Business Profile by name, cid, or placeId: categories, rating and review count, rating breakdown, address, phone, website, claimed status, opening hours, and photo count. Use it to audit the user's own profile, to compare a named competitor's, or to check whether a business has a Google Business Profile at all: it is the cheapest tool for that, at less than half the credits of search_local_businesses. Skip it when a search result already answers an identity or existence check. Uses credits. To discover businesses you cannot name yet, use search_local_businesses; for reviews and posts, use get_business_reviews and get_business_updates.",
    inputSchema: getBusinessProfileInputSchema,
    outputSchema: z.looseObject({
      profile: looseObjectOutputSchema.nullable(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: GetBusinessProfileArgs, context) => {
    const identifier = resolveBusinessIdentifier(args);
    const client = createDataforseoClient(context.billing);
    const profile = await client.business.myBusinessInfo({
      keyword: businessIdentifierKeyword(identifier),
      ...resolveBusinessLocation(args, context.project),
    });

    return mcpResponse({
      text: profile
        ? `Google Business Profile:\n${formatProfileText(profile)}`
        : "No Google Business Profile matched that identifier. For a name lookup, call again with `near` set to the storefront's coordinate, or find its cid with search_local_businesses (query = the business name). Both charge credits.",
      meta: buildProjectMeta(context, args.projectId, `/p/${args.projectId}`),
      structuredContent: { profile },
    });
  }),
};

// ---------------------------------------------------------------------------
// get_business_reviews
// ---------------------------------------------------------------------------

const getBusinessReviewsInputSchema = {
  projectId: projectIdSchema,
  ...businessIdentifierInputSchema,
  ...businessLocationInputSchema,
  depth: z
    .number()
    .int()
    .min(10)
    .max(200)
    .optional()
    .describe(
      "Number of reviews to collect (10-200). Defaults to 20. Billed per 10 reviews (per 20 when includeOtherSources is true).",
    ),
  sortBy: z
    .enum(["newest", "highest_rating", "lowest_rating", "relevant"])
    .optional()
    .describe(
      "Review sort order. Defaults to newest. Ignored when includeOtherSources is true — the extended endpoint has no sort option.",
    ),
  includeOtherSources: z
    .boolean()
    .optional()
    .describe(
      "Also collect the reviews Google shows from other sites (Yelp, Tripadvisor, Trustpilot). Defaults to false. Costs more per review and cannot be sorted.",
    ),
  taskId: z
    .string()
    .min(1)
    .max(128)
    .optional()
    .describe(
      'Resume a previous call that returned status "processing". Pass back the taskId exactly as returned (format "google:<id>" or "extended:<id>"); it selects the right endpoint on its own. Resuming charges no extra credits.',
    ),
} as const;

type GetBusinessReviewsArgs = z.infer<
  z.ZodObject<typeof getBusinessReviewsInputSchema>
>;

const REVIEWS_TASK_ID_PATTERN = /^(google|extended):(.+)$/;

function encodeReviewsTaskId(includeOtherSources: boolean, id: string): string {
  return `${includeOtherSources ? "extended" : "google"}:${id}`;
}

function parseReviewsTaskId(taskId: string): {
  endpoint: BusinessTaskEndpoint;
  taskId: string;
} {
  const match = REVIEWS_TASK_ID_PATTERN.exec(taskId);
  if (!match) {
    throw new AppError(
      "VALIDATION_ERROR",
      'taskId must be the value this tool returned, formatted as "google:<id>" or "extended:<id>".',
    );
  }
  return {
    endpoint: match[1] === "extended" ? "extended_reviews" : "reviews",
    taskId: match[2] ?? "",
  };
}

// Full review rows carry ~200-char base64 review URLs, avatar URLs, and
// xpaths; the fields below are what review-gap analysis actually reads.
const REVIEW_ROW_FIELDS = [
  "rank_absolute",
  "time_ago",
  "timestamp",
  "rating",
  "review_text",
  "original_review_text",
  "original_language",
  "profile_name",
  "local_guide",
  "reviews_count",
  "photos_count",
  "review_highlights",
  "source",
  "owner_answer",
  "owner_time_ago",
  "owner_timestamp",
  "review_id",
] as const;

const REVIEW_COLUMNS: McpTableColumn<unknown>[] = [
  { header: "#", value: (row) => readPath(row, "rank_absolute") },
  {
    header: "when",
    value: (row) => readPath(row, "time_ago") ?? readPath(row, "timestamp"),
  },
  { header: "rating", value: (row) => readPath(row, "rating", "value") },
  { header: "author", value: (row) => readPath(row, "profile_name") },
  {
    header: "source",
    value: (row) => readPath(row, "source", "title") ?? "Google",
  },
  // Review-gap analysis reads the prose, and answering reviews reads what the
  // owner already said — both need the text itself, not a length-safe stub.
  {
    header: "review",
    value: (row) => readPath(row, "review_text"),
    format: truncatedCell(300),
  },
  {
    header: "owner reply",
    value: (row) => readPath(row, "owner_answer"),
    format: truncatedCell(200),
  },
];

export const getBusinessReviewsTool = {
  name: "get_business_reviews",
  config: {
    title: "Get business reviews",
    description:
      "Get the Google reviews of a business, each with rating, author, text, and the owner's reply. Use it for review-gap analysis against competitors and to spot unanswered reviews. It usually completes within the call; a 'processing' response returns a taskId to call again with in 30-60 seconds at no extra cost. Uses credits, billed by the number of reviews collected. For the rating and review count alone, use get_business_profile.",
    inputSchema: getBusinessReviewsInputSchema,
    outputSchema: z.looseObject({
      status: z.enum(["completed", "processing"]),
      taskId: z.string(),
      reviews: z.array(looseObjectOutputSchema).optional(),
      totals: looseObjectOutputSchema.nullable().optional(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: GetBusinessReviewsArgs, context) => {
    const includeOtherSources = args.includeOtherSources ?? false;
    let task: { endpoint: BusinessTaskEndpoint; taskId: string };
    let publicTaskId: string;

    if (args.taskId) {
      task = parseReviewsTaskId(args.taskId);
      publicTaskId = args.taskId;
    } else {
      const identifier = resolveBusinessIdentifier(args);
      const client = createDataforseoClient(context.billing);
      // Only the post is metered; the polling below collects for free.
      const postedId = await client.business.reviewsTaskPost({
        ...identifier,
        ...resolveBusinessLocation(args, context.project),
        depth: args.depth ?? 20,
        // The fetcher's extended branch has no sort_by and ignores this.
        sortBy: args.sortBy ?? "newest",
        includeOtherSources,
      });
      task = {
        endpoint: includeOtherSources ? "extended_reviews" : "reviews",
        taskId: postedId,
      };
      publicTaskId = encodeReviewsTaskId(includeOtherSources, postedId);
    }

    const outcome = await pollBusinessTask(task, publicTaskId);
    if (outcome.status === "pending") {
      return mcpResponse({
        text: `Review collection is still running. Call get_business_reviews again with taskId "${publicTaskId}" in 30-60 seconds — resuming charges no extra credits.`,
        meta: buildProjectMeta(context, args.projectId, `/p/${args.projectId}`),
        structuredContent: { status: "processing", taskId: publicTaskId },
      });
    }

    const reviews = resultItems(outcome.result).map((row) =>
      pickRowFields(row, REVIEW_ROW_FIELDS),
    );
    const totals = outcome.result
      ? {
          title: outcome.result.title ?? null,
          reviews_count: outcome.result.reviews_count ?? null,
          rating: outcome.result.rating ?? null,
          cid: outcome.result.cid ?? null,
          place_id: outcome.result.place_id ?? null,
        }
      : null;

    const header = `Collected ${reviews.length} reviews${typeof totals?.reviews_count === "number" ? ` of ${totals.reviews_count} total` : ""}.`;
    return mcpResponse({
      text:
        reviews.length === 0
          ? outcome.result
            ? `${header} This profile has no reviews matching the request.`
            : `${header} Google returned nothing for this business: either it has no reviews or the identifier didn't match a profile. Confirm the business with get_business_profile, or pass its cid.`
          : `${header} Reviews longer than 300 characters and owner replies longer than 200 end in "…" (full text in structuredContent).\n${formatMcpTable(reviews, REVIEW_COLUMNS)}`,
      meta: buildProjectMeta(context, args.projectId, `/p/${args.projectId}`),
      structuredContent: {
        status: "completed",
        taskId: publicTaskId,
        reviews,
        totals,
      },
    });
  }),
};

// ---------------------------------------------------------------------------
// get_business_updates
// ---------------------------------------------------------------------------

const getBusinessUpdatesInputSchema = {
  projectId: projectIdSchema,
  ...businessIdentifierInputSchema,
  ...businessLocationInputSchema,
  depth: z
    .number()
    .int()
    .min(10)
    .max(100)
    .optional()
    .describe("Number of posts to collect (10-100). Defaults to 10."),
  taskId: z
    .string()
    .min(1)
    .max(128)
    .optional()
    .describe(
      'Resume a previous call that returned status "processing". Pass back the taskId exactly as returned. Resuming charges no extra credits.',
    ),
} as const;

type GetBusinessUpdatesArgs = z.infer<
  z.ZodObject<typeof getBusinessUpdatesInputSchema>
>;

// Post rows ship image CDN URLs and xpaths nothing downstream reads.
const BUSINESS_UPDATE_ROW_FIELDS = [
  "rank_absolute",
  "author",
  "post_date",
  "timestamp",
  "post_text",
  "snippet",
  "url",
  "links",
] as const;

/** Post CTA links as "title → url"; the raw array would land in the cell as
 *  JSON, and the CTA target is the point of auditing offers and events. */
function formatPostLinks(links: unknown): string {
  if (!Array.isArray(links) || links.length === 0) return "—";
  const rendered = links.map((link) => {
    const url = readString(link, "url");
    const title = readString(link, "title") ?? readString(link, "type");
    if (url == null) return title ?? "";
    return title == null ? url : `${title} → ${url}`;
  });
  return rendered.filter((entry) => entry !== "").join("; ") || "—";
}

const BUSINESS_UPDATE_COLUMNS: McpTableColumn<unknown>[] = [
  { header: "#", value: (row) => readPath(row, "rank_absolute") },
  {
    header: "posted",
    value: (row) => readPath(row, "post_date") ?? readPath(row, "timestamp"),
  },
  { header: "author", value: (row) => readPath(row, "author") },
  {
    header: "post",
    value: (row) => readPath(row, "post_text") ?? readPath(row, "snippet"),
    format: truncatedCell(300),
  },
  { header: "url", value: (row) => readPath(row, "url") },
  { header: "links", value: (row) => formatPostLinks(readPath(row, "links")) },
];

export const getBusinessUpdatesTool = {
  name: "get_business_updates",
  config: {
    title: "Get business updates",
    description:
      "Get the posts (updates, offers, events) published on a Google Business Profile. Use it to check posting activity and recency on the user's profile or a competitor's. It usually completes within the call; a 'processing' response returns a taskId to call again with in 30-60 seconds at no extra cost. Uses credits.",
    inputSchema: getBusinessUpdatesInputSchema,
    outputSchema: z.looseObject({
      status: z.enum(["completed", "processing"]),
      taskId: z.string(),
      updates: z.array(looseObjectOutputSchema).optional(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: GetBusinessUpdatesArgs, context) => {
    let taskId: string;
    if (args.taskId) {
      if (args.taskId.includes(":")) {
        throw new AppError(
          "VALIDATION_ERROR",
          "That looks like a get_business_reviews taskId; pass the bare taskId this tool returned.",
        );
      }
      taskId = args.taskId;
    } else {
      const identifier = resolveBusinessIdentifier(args);
      const client = createDataforseoClient(context.billing);
      taskId = await client.business.updatesTaskPost({
        keyword: businessIdentifierKeyword(identifier),
        ...resolveBusinessLocation(args, context.project),
        depth: args.depth ?? 10,
      });
    }

    const outcome = await pollBusinessTask(
      { endpoint: "my_business_updates", taskId },
      taskId,
    );
    if (outcome.status === "pending") {
      return mcpResponse({
        text: `Post collection is still running. Call get_business_updates again with taskId "${taskId}" in 30-60 seconds — resuming charges no extra credits.`,
        meta: buildProjectMeta(context, args.projectId, `/p/${args.projectId}`),
        structuredContent: { status: "processing", taskId },
      });
    }

    const updates = resultItems(outcome.result).map((row) =>
      pickRowFields(row, BUSINESS_UPDATE_ROW_FIELDS),
    );
    const header = `Collected ${updates.length} Google Business posts.`;
    return mcpResponse({
      text:
        updates.length === 0
          ? outcome.result
            ? `${header} This profile has published no posts.`
            : `${header} Google returned nothing for this business: either it has no posts or the identifier didn't match a profile. Confirm the business with get_business_profile, or pass its cid.`
          : `${header} Posts longer than 300 characters end in "…" (full text in structuredContent).\n${formatMcpTable(updates, BUSINESS_UPDATE_COLUMNS)}`,
      meta: buildProjectMeta(context, args.projectId, `/p/${args.projectId}`),
      structuredContent: { status: "completed", taskId, updates },
    });
  }),
};

// ---------------------------------------------------------------------------
// list_business_categories
// ---------------------------------------------------------------------------

const BUSINESS_CATEGORIES_CACHE_NAMESPACE = "local:business-categories";
const BUSINESS_CATEGORIES_TTL_SECONDS = 7 * 24 * 60 * 60;

const cachedCategoriesSchema = z.array(
  z.object({ category: z.string(), businessCount: z.number().nullable() }),
);

const listBusinessCategoriesInputSchema = {
  projectId: projectIdSchema,
  query: z
    .string()
    .min(1)
    .max(80)
    .optional()
    .describe(
      "Case-insensitive substring to match against category slugs (e.g. 'plumb').",
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .optional()
    .describe("Maximum categories to return (1-200). Defaults to 50."),
} as const;

type ListBusinessCategoriesArgs = z.infer<
  z.ZodObject<typeof listBusinessCategoriesInputSchema>
>;

const BUSINESS_CATEGORY_COLUMNS: McpTableColumn<{
  category: string;
  businessCount: number | null;
}>[] = [
  { header: "category", value: (row) => row.category },
  { header: "businesses", value: (row) => row.businessCount },
];

export const listBusinessCategoriesTool = {
  name: "list_business_categories",
  config: {
    title: "List business categories",
    description:
      "List Google Business categories, ranked by how many businesses use them. Use it to find valid category slugs, such as 'pizza_restaurant', for search_local_businesses; pass query to match part of a slug. Uses no credits.",
    inputSchema: listBusinessCategoriesInputSchema,
    outputSchema: z.looseObject({
      categories: z.array(
        z.looseObject({
          category: z.string(),
          businessCount: z.number().nullable(),
        }),
      ),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: ListBusinessCategoriesArgs, context) => {
      // The upstream list takes no parameters, so one cache entry serves every
      // query/limit combination; filtering happens below, in memory.
      const cacheKey = await buildCacheKey(
        BUSINESS_CATEGORIES_CACHE_NAMESPACE,
        {},
      );
      const cached = cachedCategoriesSchema.safeParse(
        await getCached(cacheKey),
      );
      let all = cached.success ? cached.data : null;
      if (!all) {
        // Free at DataForSEO, so this skips the metered client — see index.ts.
        all = (await fetchBusinessListingsCategories()).data;
        await setCached(cacheKey, all, BUSINESS_CATEGORIES_TTL_SECONDS).catch(
          (error) => {
            console.error("local-seo.categories.cache-write failed:", error);
          },
        );
      }

      const query = args.query?.toLowerCase();
      const matched = query
        ? all.filter((row) => row.category.toLowerCase().includes(query))
        : all;
      const categories = matched.slice(0, args.limit ?? 50);

      const header = `Found ${matched.length} categories${query ? ` matching "${args.query}"` : ""}; showing ${categories.length}.`;
      return mcpResponse({
        text:
          categories.length === 0
            ? header
            : `${header}\n${formatMcpTable(categories, BUSINESS_CATEGORY_COLUMNS)}`,
        meta: buildProjectMeta(context, args.projectId, `/p/${args.projectId}`),
        structuredContent: { categories },
      });
    },
  ),
};

// ---------------------------------------------------------------------------
// get_local_rank_grid
// ---------------------------------------------------------------------------

// The grid's searches run as queued Maps tasks (~5-40 s each, in parallel at
// DataForSEO). Polling stops 40 s into the call so it answers inside the 60 s
// many MCP clients wait; tasks still running are collected by the next call.
const RANK_GRID_COLLECT_MS = 40_000;
const RANK_GRID_POLL_INTERVAL_MS = 5000;
// The posted task ids are the grid's receipt: the same grid again within this
// window collects those searches instead of buying them twice, so a caller
// that lost the response, or got "processing", can simply call again.
const RANK_GRID_RECEIPT_TTL_SECONDS = 60 * 60;
const rankGridReceiptSchema = z.array(z.string().nullable());

const getLocalRankGridInputSchema = {
  projectId: projectIdSchema,
  keyword: z
    .string()
    .min(1)
    .max(120)
    .describe("Search query to run on Google Maps at every grid point."),
  target: z
    .object({
      cid: z
        .string()
        .min(1)
        .max(64)
        .optional()
        .describe("Match rows whose cid equals this value (most reliable)."),
      placeId: z
        .string()
        .min(1)
        .max(256)
        .optional()
        .describe("Match rows whose place_id equals this value."),
      name: z
        .string()
        .min(1)
        .max(200)
        .optional()
        .describe(
          "Match rows whose title contains this text (case-insensitive). Used only when neither cid nor placeId is given.",
        ),
    })
    .describe(
      "The business to locate in each result set. Supply at least one of cid, placeId, or name.",
    ),
  center: z
    .object({
      latitude: z.number().min(-90).max(90).describe("Latitude of the center."),
      longitude: z
        .number()
        .min(-180)
        .max(180)
        .describe("Longitude of the center."),
    })
    .describe("Coordinate the grid is centered on (usually the storefront)."),
  gridSize: z
    .union([z.literal(3), z.literal(5)])
    .optional()
    .describe("Grid width: 3 (9 searches) or 5 (25 searches). Defaults to 3."),
  spacingKm: z
    .number()
    .min(0.25)
    .max(10)
    .optional()
    .describe(
      "Distance between neighbouring grid points, in km. Defaults to 2.",
    ),
  device: z
    .enum(["desktop", "mobile"])
    .optional()
    .describe("Device the SERP is rendered for. Defaults to mobile."),
  zoom: z
    .number()
    .int()
    .min(4)
    .max(18)
    .optional()
    .describe(
      "Map zoom every point is searched at. Defaults to a zoom derived from gridSize, spacingKm and latitude so every point's viewport reaches the grid's center; override only when you need a specific viewport.",
    ),
  languageCode: languageCodeSchema.optional(),
} as const;

type GetLocalRankGridArgs = z.infer<
  z.ZodObject<typeof getLocalRankGridInputSchema>
>;

type GridPoint = {
  row: number;
  col: number;
  latitude: number;
  longitude: number;
};

type MatchedBusiness = {
  title: string | null;
  cid: string | null;
  placeId: string | null;
};

type GridPointResult = GridPoint & {
  rank: number | null;
  // How many businesses the SERP returned there, and who ranked first: a null
  // rank with a full result set means outranked; with a near-empty one it
  // means a sparse SERP. Both absent when the point's search failed.
  resultsCount?: number;
  topResult?: { title: string | null; cid: string | null } | null;
  error?: boolean;
};

function matchGridItem(
  items: ReturnType<typeof unpaidMapListings>,
  target: { cid?: string; placeId?: string; name?: string },
) {
  // A name only identifies the business when no id was given: with an id, a
  // title match can be a different business with a similar name.
  const name =
    target.cid == null && target.placeId == null
      ? target.name?.toLowerCase()
      : undefined;
  return items.find(({ item }) => {
    if (target.cid != null && readPath(item, "cid") === target.cid) return true;
    if (target.placeId != null && readPath(item, "place_id") === target.placeId)
      return true;
    if (name == null) return false;
    const title = readPath(item, "title");
    return typeof title === "string" && title.toLowerCase().includes(name);
  });
}

/** Polls one grid task until it finishes or the deadline passes. */
async function collectRankGridTask(
  taskId: string | null,
  deadline: number,
): Promise<LocalSerpTaskOutcome> {
  // A point DataForSEO refused at post time has no task to collect.
  if (!taskId) {
    return {
      status: "failed",
      message: "DataForSEO did not accept this search.",
    };
  }
  for (;;) {
    const outcome = await fetchLocalSerpTaskResult(taskId);
    if (outcome.status === "failed") {
      console.warn(
        `[local-rank-grid] task ${taskId} failed: ${outcome.message}`,
      );
    }
    if (
      outcome.status !== "pending" ||
      Date.now() + RANK_GRID_POLL_INTERVAL_MS > deadline
    ) {
      return outcome;
    }
    await wait(RANK_GRID_POLL_INTERVAL_MS);
  }
}

function renderGrid(results: GridPointResult[], gridSize: number): string {
  const lines: string[] = [];
  for (let row = 0; row < gridSize; row++) {
    // buildLocalGrid emits row-major order and results keep it.
    const cells = results
      .slice(row * gridSize, (row + 1) * gridSize)
      .map((point) =>
        (point.error ? "x" : (point.rank?.toString() ?? "–")).padStart(2, " "),
      );
    lines.push(cells.join(" "));
  }
  return lines.join("\n");
}

// The map above is only ranks, so every cell's context — where the point is,
// how contested it was, who won it — lives here. Coordinates are pre-formatted
// because formatMcpCell's 2-decimal rounding would move a point by kilometres.
const GRID_POINT_COLUMNS: McpTableColumn<GridPointResult>[] = [
  { header: "row", value: (point) => point.row },
  { header: "col", value: (point) => point.col },
  { header: "lat", value: (point) => formatCoordinate(point.latitude) },
  { header: "lon", value: (point) => formatCoordinate(point.longitude) },
  {
    header: "rank",
    value: (point) => (point.error ? "search failed" : point.rank),
  },
  { header: "results", value: (point) => point.resultsCount },
  {
    header: "top result",
    value: (point) => point.topResult?.title,
    format: truncatedCell(60),
  },
  { header: "top cid", value: (point) => point.topResult?.cid },
];

function formatMatchedBusiness(business: MatchedBusiness | null): string {
  if (!business) {
    return "Matched business: none — the target was not found at any point, so no point has a rank. If its name may not match the Maps listing, get its cid from get_local_serp_results at the center, then call get_local_rank_grid again with target.cid and the same other arguments within an hour; that re-reads these searches at no extra charge.";
  }
  return `Matched business: ${formatMcpCell(business.title)} (cid ${formatMcpCell(business.cid)}, place_id ${formatMcpCell(business.placeId)}).`;
}

export const getLocalRankGridTool = {
  name: "get_local_rank_grid",
  config: {
    title: "Get local rank grid",
    description:
      "Map how far a business's Google Maps visibility reaches: runs one Maps search per point of a square grid around a coordinate and reports where the target business ranks at each point, plus each point's result count and #1 business. Ranks, counts and leaders exclude sponsored listings. Uses credits per grid point: 3x3 = 9 searches (the sensible default), 5x5 = 25. It usually finishes within the call; if you get status 'processing' or lose the response, repeat the call with the same arguments in about a minute: within an hour it collects the same searches at no extra charge. For one Maps result list from a single point, use get_local_serp_results. To read a tracked business's saved checks at no cost, use get_local_rank_tracker first.",
    inputSchema: getLocalRankGridInputSchema,
    outputSchema: z.looseObject({
      status: z.enum(["completed", "processing"]),
      distanceUnit: z
        .enum(DistanceUnit)
        .optional()
        .describe(
          "The unit to write distances in for this user: their Settings choice, else miles for a US project and km otherwise.",
        ),
      pointsReady: z.number().optional(),
      pointsTotal: z.number().optional(),
      retryAfterSeconds: z.number().optional(),
      grid: z
        .array(
          z.looseObject({
            row: z.number(),
            col: z.number(),
            latitude: z.number(),
            longitude: z.number(),
            rank: z.number().nullable(),
            resultsCount: z.number().optional(),
            topResult: z
              .looseObject({
                title: z.string().nullable(),
                cid: z.string().nullable(),
              })
              .nullable()
              .optional(),
            error: z.boolean().optional(),
          }),
        )
        .optional(),
      summary: z
        .looseObject({
          pointsSearched: z.number(),
          pointsFound: z.number(),
          averageRank: z.number().nullable(),
          top3Count: z.number(),
          top10Count: z.number(),
        })
        .optional(),
      matchedBusiness: z
        .looseObject({
          title: z.string().nullable(),
          cid: z.string().nullable(),
          placeId: z.string().nullable(),
        })
        .nullable()
        .optional(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: GetLocalRankGridArgs, context) => {
    if (
      args.target.cid == null &&
      args.target.placeId == null &&
      args.target.name == null
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "target needs at least one of cid, placeId, or name.",
      );
    }

    const deadline = Date.now() + RANK_GRID_COLLECT_MS;
    const gridSize = args.gridSize ?? 3;
    const spacingKm = args.spacingKm ?? 2;
    const zoom =
      args.zoom ?? localGridZoom({ gridSize, spacingKm }, args.center.latitude);
    const device = args.device ?? "mobile";
    const languageCode = args.languageCode ?? context.project.languageCode;
    const points = buildLocalGrid(args.center, gridSize, spacingKm);

    // The target is not part of the key: it only filters the collected rows.
    const receiptKey = await buildCacheKey("mcp:local-rank-grid", {
      organizationId: context.billing.organizationId,
      projectId: args.projectId,
      keyword: args.keyword,
      latitude: args.center.latitude,
      longitude: args.center.longitude,
      gridSize,
      spacingKm,
      zoom,
      device,
      languageCode,
    });
    const receipt = rankGridReceiptSchema.safeParse(
      await getCachedStrict(receiptKey),
    );
    let taskIds: Array<string | null>;
    if (receipt.success) {
      taskIds = receipt.data;
    } else {
      // Only the post is metered; collection is free.
      taskIds = await createDataforseoClient(
        context.billing,
      ).serp.localTaskPost({
        keyword: args.keyword,
        locationCoordinates: points.map((point) =>
          formatLocalSerpCoordinate({ ...point, zoom }),
        ),
        languageCode,
        device,
        depth: LOCAL_RANK_DEPTH,
      });
      // The searches are already paid for, so a failed receipt write must not
      // fail this call; it only means a repeat would buy them again.
      await setCached(receiptKey, taskIds, RANK_GRID_RECEIPT_TTL_SECONDS).catch(
        (error) => {
          console.error("[local-rank-grid] receipt write failed:", error);
        },
      );
    }

    const outcomes = await Promise.all(
      taskIds.map((taskId) => collectRankGridTask(taskId, deadline)),
    );
    const ready = outcomes.filter(
      (outcome) => outcome.status !== "pending",
    ).length;
    if (ready < points.length) {
      return mcpResponse({
        text: `Local rank grid for "${args.keyword}": ${ready} of ${points.length} searches are back. Call get_local_rank_grid again with the same arguments in about a minute to collect the rest; that charges no extra credits.`,
        meta: buildProjectMeta(context, args.projectId, `/p/${args.projectId}`),
        // Clients that read only structured results still see the progress
        // and when to call again.
        structuredContent: {
          status: "processing",
          pointsReady: ready,
          pointsTotal: points.length,
          retryAfterSeconds: 60,
        },
      });
    }

    // Every search failing means a systemic failure, not a business that
    // simply doesn't rank — surface it instead of an empty grid.
    const failures = outcomes.flatMap((outcome) =>
      outcome.status === "failed" ? [outcome.message] : [],
    );
    if (failures.length === points.length) {
      // Forget the receipt so a retry posts fresh searches instead of
      // replaying this failure for the next hour.
      await setCached(receiptKey, null, 0).catch((error) => {
        console.error("[local-rank-grid] receipt reset failed:", error);
      });
      throw new AppError(
        "UPSTREAM_UNAVAILABLE",
        `Every grid search failed at DataForSEO: ${failures[0]}`,
      );
    }

    let matchedBusiness: MatchedBusiness | null = null;
    const grid = points.map((point, index): GridPointResult => {
      const outcome = outcomes[index];
      if (outcome.status !== "completed") {
        return { ...point, rank: null, error: true };
      }
      const items = unpaidMapListings(outcome.items);
      const match = matchGridItem(items, args.target);
      if (match && !matchedBusiness) {
        matchedBusiness = {
          title: readString(match.item, "title"),
          cid: readString(match.item, "cid"),
          placeId: readString(match.item, "place_id"),
        };
      }
      const first = items[0]?.item;
      return {
        ...point,
        rank: match?.rank ?? null,
        resultsCount: items.length,
        topResult:
          first == null
            ? null
            : {
                title: readString(first, "title"),
                cid: readString(first, "cid"),
              },
      };
    });

    const found = grid.filter((point) => point.rank != null);
    const ranks = found.map((point) => point.rank ?? 0);
    const summary = {
      pointsSearched: grid.length,
      pointsFound: found.length,
      averageRank: ranks.length
        ? Number(
            (ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length).toFixed(
              2,
            ),
          )
        : null,
      top3Count: ranks.filter((rank) => rank <= 3).length,
      top10Count: ranks.filter((rank) => rank <= 10).length,
    };

    const distanceUnit = await DistanceUnitService.get({
      userId: context.auth.userId,
      fallback: distanceUnitForMarket(context.project.locationCode),
    });
    const text = [
      `Local rank grid for "${args.keyword}" (${gridSize}x${gridSize}, ${formatDistance(spacingKm, distanceUnit)} between points, zoom ${zoom}, top ${LOCAL_RANK_DEPTH} checked). Write distances for this user in ${distanceUnit === DistanceUnit.Mi ? "miles" : "kilometers"} (distanceUnit "${distanceUnit}").`,
      formatMatchedBusiness(matchedBusiness),
      `Rank per point, north at the top ("–" = not among the results returned there, "x" = search failed but may still be charged):`,
      renderGrid(grid, gridSize),
      `- ranked at ${summary.pointsFound} of ${summary.pointsSearched} points`,
      `- average rank where found: ${summary.averageRank ?? "—"}`,
      `- top 3 at ${summary.top3Count} points, top 10 at ${summary.top10Count} points`,
      `Every point (row 0 = north edge, col 0 = west edge). An empty rank next to a full results count means outranked there; next to a small count it means the SERP was sparse:`,
      formatMcpTable(grid, GRID_POINT_COLUMNS),
    ].join("\n");

    return mcpResponse({
      text,
      meta: buildProjectMeta(context, args.projectId, `/p/${args.projectId}`),
      structuredContent: {
        status: "completed",
        distanceUnit,
        grid,
        summary,
        matchedBusiness,
      },
    });
  }),
};
