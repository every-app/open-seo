import { z } from "zod";
import {
  GSC_BRANDED_CLASSIFICATIONS,
  GSC_SEARCH_SCOPES,
  type GscSearchScope,
} from "@/shared/gsc";
import {
  optionalSearchPositiveIntParam,
  searchTextParam,
} from "@/types/schemas/domain";

/** Date ranges offered by the Search Performance page. A deliberate subset of
 *  the GSC agent ranges (GSC_DATE_RANGES in searchAnalytics.ts); assignability
 *  to GscDateRange is compiler-checked at the resolveDateRange call site. */
export const SEARCH_PERFORMANCE_RANGES = [
  "last_7_days",
  "last_28_days",
  "last_3_months",
] as const;

/** Search Console reports the page offers. Web multimodal, Discover, and Google
 *  News have no queries; Discover and Google News also have no position. */
export const SEARCH_PERFORMANCE_TYPES = [
  "web",
  "webMultimodal",
  "discover",
  "googleNews",
] as const;
export type SearchPerformanceType = (typeof SEARCH_PERFORMANCE_TYPES)[number];

export const SEARCH_PERFORMANCE_SCOPES = GSC_SEARCH_SCOPES;
export type SearchPerformanceScope = GscSearchScope;

/** Google supports `scope: "generativeAi"` on web, web multimodal, and Discover. */
export function searchTypeSupportsGenerativeAi(
  type: SearchPerformanceType,
): boolean {
  return type === "web" || type === "webMultimodal" || type === "discover";
}

/** Drop a leftover `generativeAi` scope when the active search type rejects it. */
export function effectiveSearchScope(
  type: SearchPerformanceType,
  scope?: SearchPerformanceScope,
): SearchPerformanceScope {
  return scope === "generativeAi" && searchTypeSupportsGenerativeAi(type)
    ? "generativeAi"
    : "overall";
}

/** Only overall Web search reports individual queries (and branded splits). */
export function searchSupportsQueries(
  type: SearchPerformanceType,
  scope: SearchPerformanceScope,
): boolean {
  return type === "web" && scope === "overall";
}

/** Average position is reported on overall Web and Web multimodal only. */
export function searchSupportsPosition(
  type: SearchPerformanceType,
  scope: SearchPerformanceScope,
): boolean {
  return (type === "web" || type === "webMultimodal") && scope === "overall";
}

/** Google rejects a device filter on Discover. */
export function searchSupportsDevice(type: SearchPerformanceType): boolean {
  return type !== "discover";
}

/** Device values exactly as the GSC `device` dimension returns/accepts them. */
export const GSC_DEVICES = ["DESKTOP", "MOBILE", "TABLET"] as const;

export type SearchPerformanceDateRange =
  (typeof SEARCH_PERFORMANCE_RANGES)[number];
export type SearchPerformanceDevice = (typeof GSC_DEVICES)[number];

// Shared report/table filters. Spread into each request schema so the overview
// and the paginated table calls always accept the exact same filter surface.
const reportEndDate = z.iso
  .date()
  .refine(
    (day) =>
      day >= "2015-01-01" && day <= new Date().toISOString().slice(0, 10),
  );

const searchPerformanceFilterShape = {
  through: reportEndDate.optional(),
  pageFilter: z
    .object({
      operator: z.enum(["contains", "equals"]),
      expression: z.string().trim().min(1).max(4096),
    })
    .optional(),
  queryFilter: z
    .object({
      operator: z.enum(["contains", "equals"]),
      expression: z.string().trim().min(1).max(4096),
    })
    .optional(),
  projectId: z.string().min(1),
  searchType: z.enum(SEARCH_PERFORMANCE_TYPES).default("web"),
  searchScope: z.enum(SEARCH_PERFORMANCE_SCOPES).default("overall"),
  dateRange: z.enum(SEARCH_PERFORMANCE_RANGES).default("last_28_days"),
  device: z.enum(GSC_DEVICES).optional(),
  // Google's own branded/non-branded split of queries. It can't be combined
  // with a query filter, so the page sets one or the other.
  brand: z.enum(GSC_BRANDED_CLASSIFICATIONS).optional(),
  // ISO-3166-1 alpha-3, the code GSC returns in `country` dimension keys.
  country: z
    .string()
    .length(3)
    .transform((value) => value.toLowerCase())
    .optional(),
};

export const searchPerformanceInputSchema = z.object(
  searchPerformanceFilterShape,
);

/** Default Opportunities band ("striking distance"): already ranking, not yet
 *  in the top spots. Applied only when neither bound is explicitly set, so
 *  open-ended ranges like 21+ (minPosition=21, maxPosition=undefined) stay open. */
export const OPPORTUNITY_DEFAULT_MIN_POSITION = 5;
export const OPPORTUNITY_DEFAULT_MAX_POSITION = 20;

export type OpportunityPositionRange = {
  minPosition?: number;
  maxPosition?: number;
};

/** Resolve an explicit or unset position band. When neither bound is set (or
 *  the bounds are inverted), fall back to the default 5–20 striking-distance
 *  band. */
export function resolveOpportunityPositionRange(
  range: OpportunityPositionRange,
): OpportunityPositionRange {
  const { minPosition, maxPosition } = range;
  if (
    (minPosition === undefined && maxPosition === undefined) ||
    (minPosition !== undefined &&
      maxPosition !== undefined &&
      minPosition > maxPosition)
  ) {
    return {
      minPosition: OPPORTUNITY_DEFAULT_MIN_POSITION,
      maxPosition: OPPORTUNITY_DEFAULT_MAX_POSITION,
    };
  }
  return {
    ...(minPosition !== undefined ? { minPosition } : {}),
    ...(maxPosition !== undefined ? { maxPosition } : {}),
  };
}

export function isDefaultOpportunityPositionRange(
  range: OpportunityPositionRange,
): boolean {
  return (
    range.minPosition === OPPORTUNITY_DEFAULT_MIN_POSITION &&
    range.maxPosition === OPPORTUNITY_DEFAULT_MAX_POSITION
  );
}

/** Opportunities under the page's filters and chosen position band. */
export const searchPerformanceOpportunitiesInputSchema = z
  .object({
    ...searchPerformanceFilterShape,
    minPosition: z.number().finite().min(1).optional(),
    maxPosition: z.number().finite().min(1).optional(),
  })
  .refine(
    (data) =>
      data.minPosition === undefined ||
      data.maxPosition === undefined ||
      data.minPosition <= data.maxPosition,
    {
      message: "Minimum position must be at most maximum position.",
      path: ["minPosition"],
    },
  );

/** The dimensions that get their own paginated table (query + page). */
export const SEARCH_PERFORMANCE_TABLE_DIMENSIONS = ["query", "page"] as const;
export type SearchPerformanceTableDimension =
  (typeof SEARCH_PERFORMANCE_TABLE_DIMENSIONS)[number];

export const SEARCH_PERFORMANCE_PAGE_SIZES = [25, 50, 100] as const;
export const SEARCH_PERFORMANCE_DEFAULT_PAGE_SIZE = 25;

export const searchPerformanceTableInputSchema = z.object({
  ...searchPerformanceFilterShape,
  dimension: z.enum(SEARCH_PERFORMANCE_TABLE_DIMENSIONS),
  page: z.number().int().positive().default(1),
  pageSize: z
    .number()
    .int()
    .refine((value) =>
      (SEARCH_PERFORMANCE_PAGE_SIZES as readonly number[]).includes(value),
    )
    .default(SEARCH_PERFORMANCE_DEFAULT_PAGE_SIZE),
});

/** One whole dimension under the page's filters: the export (capped, rather
 *  than a single page) and the biggest changes between periods. */
export const searchPerformanceDimensionInputSchema = z.object({
  ...searchPerformanceFilterShape,
  dimension: z.enum(SEARCH_PERFORMANCE_TABLE_DIMENSIONS),
});

/** One query or page, opened from a table row. */
export const searchPerformanceDetailInputSchema = z.object({
  ...searchPerformanceFilterShape,
  dimension: z.enum(SEARCH_PERFORMANCE_TABLE_DIMENSIONS),
  key: z.string().min(1).max(4096),
});

export const SEARCH_PERFORMANCE_TABS = [
  "striking",
  "queries",
  "pages",
] as const;
export type SearchPerformanceTab = (typeof SEARCH_PERFORMANCE_TABS)[number];

const textMatchParam = z
  .enum(["contains", "equals"])
  .optional()
  .catch(undefined);

const optionalSearchPositionParam = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^\d+(\.\d+)?$/)
      .transform(Number),
  ])
  .pipe(z.number().finite().min(1))
  .optional()
  .catch(undefined);

/** /p/$projectId/search-performance query params. */
export const searchPerformanceSearchSchema = z.object({
  tab: z.enum(SEARCH_PERFORMANCE_TABS).optional().catch(undefined),
  type: z.enum(SEARCH_PERFORMANCE_TYPES).optional().catch(undefined),
  scope: z.enum(SEARCH_PERFORMANCE_SCOPES).optional().catch(undefined),
  range: z.enum(SEARCH_PERFORMANCE_RANGES).optional().catch(undefined),
  through: reportEndDate.optional().catch(undefined),
  device: z.enum(GSC_DEVICES).optional().catch(undefined),
  brand: z.enum(GSC_BRANDED_CLASSIFICATIONS).optional().catch(undefined),
  country: z.string().length(3).optional().catch(undefined),
  pageText: searchTextParam,
  pageMatch: textMatchParam,
  queryText: searchTextParam,
  queryMatch: textMatchParam,
  minPos: optionalSearchPositionParam,
  maxPos: optionalSearchPositionParam,
  page: optionalSearchPositiveIntParam,
  size: z.coerce
    .number()
    .refine((value) =>
      (SEARCH_PERFORMANCE_PAGE_SIZES as readonly number[]).includes(value),
    )
    .optional()
    .catch(undefined),
});

export type SearchPerformanceSearch = z.infer<
  typeof searchPerformanceSearchSchema
>;
