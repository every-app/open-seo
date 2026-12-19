import { z } from "zod";
import type { GoogleJobsItem } from "@/server/lib/dataforseo";
import { invalidFieldName } from "@/server/lib/dataforseo/envelope";
import { GOOGLE_JOBS_MAX_DEPTH } from "@/server/lib/dataforseo/serp";
import { assertLocalResearchLocation } from "@/server/features/keywords/services/research/local-volume";
import { readGoogleJobs } from "@/server/features/keywords/services/research/serpReads";
import { AppError } from "@/server/lib/errors";
import { buildCacheKey } from "@/server/lib/r2-cache";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import {
  languageCodeSchema,
  locationCodeSchema,
  projectIdSchema,
} from "@/server/mcp/schemas";
import { formatMcpTable, type McpTableColumn } from "@/server/mcp/table";
import { LOCATION_OPTIONS, resolveMarket } from "@/shared/keyword-locations";

const DEFAULT_DEPTH = 10;

const inputSchema = {
  projectId: projectIdSchema,
  keyword: z
    .string()
    .min(1)
    .max(700)
    .describe(
      'Job search query, e.g. "registered nurse jobs" or "physical therapist jobs". Include "jobs" in the query — Google Jobs often returns 0 listings for a bare profession name (especially local service roles like "physical therapist" or "plumber").',
    ),
  locationCode: locationCodeSchema.optional(),
  languageCode: languageCodeSchema.optional(),
  locationName: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Optional city, county, or region inside the country, for local jobs. Call search_serp_locations first and pass its locationName verbatim (prefer a City entry when pairing with radiusKm). Same price.",
    ),
  radiusKm: z
    .number()
    .positive()
    .max(300)
    .optional()
    .describe(
      "Optional search radius around the location in kilometres, up to 300 (miles × 1.609). Pairs best with a City locationName; defaults to Google's own area for the location.",
    ),
  depth: z
    .number()
    .int()
    .min(10)
    .max(GOOGLE_JOBS_MAX_DEPTH)
    .multipleOf(10)
    .optional()
    .describe(
      `How many job listings to read — a multiple of 10 from 10 to ${GOOGLE_JOBS_MAX_DEPTH}, default ${DEFAULT_DEPTH}. Each 10 costs ~2 credits.`,
    ),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

const jobSchema = z.looseObject({
  position: z.number().nullable(),
  title: z.string().nullable(),
  employer: z.string().nullable(),
  employerUrl: z.string().nullable(),
  location: z.string().nullable(),
  // The job board or site Google found the listing on ("via LinkedIn").
  source: z.string().nullable(),
  url: z.string().nullable(),
  salary: z.string().nullable(),
  employmentType: z.string().nullable(),
  posted: z.string().nullable(),
  postedAt: z.string().nullable(),
});

type Job = z.infer<typeof jobSchema>;

function toJob(item: GoogleJobsItem): Job {
  return {
    position: item.rank_group ?? null,
    title: item.title ?? null,
    employer: item.employer_name ?? null,
    employerUrl: item.employer_url ?? null,
    location: item.location ?? null,
    source: item.source_name ?? null,
    url: item.source_url ?? null,
    salary: item.salary ?? null,
    employmentType: item.contract_type ?? null,
    posted: item.time_ago ?? null,
    postedAt: item.timestamp ?? null,
  };
}

const JOB_COLUMNS: McpTableColumn<Job>[] = [
  { header: "#", value: (job) => job.position },
  { header: "title", value: (job) => job.title },
  { header: "employer", value: (job) => job.employer },
  { header: "location", value: (job) => job.location },
  { header: "salary", value: (job) => job.salary },
  { header: "type", value: (job) => job.employmentType },
  { header: "posted", value: (job) => job.posted },
  { header: "source", value: (job) => job.source },
  { header: "url", value: (job) => job.url },
];

export const searchGoogleJobsTool = {
  name: "search_google_jobs",
  config: {
    title: "Search Google Jobs",
    description:
      "Get the job listings Google shows in Google Jobs for a search, in Google's order: title, employer, location, salary, employment type, when it was posted, and the job board or site it came from with its URL. Use it to check whether a site's job postings appear in Google Jobs and which boards outrank it, or to see who is hiring for a role in a market. Usually answers in 10-40 seconds; when it says the search is still running, wait about a minute before calling it again with the same arguments to collect it at no extra charge. Repeating a completed call within 12 hours returns the same results at no charge (empty results are not cached). Costs ~2 credits per 10 listings (default 10), billed when the search starts. For regular Google results, use get_serp_results.",
    inputSchema,
    outputSchema: z.looseObject({
      status: z.enum(["completed", "processing"]),
      keyword: z.string(),
      locationCode: z.number(),
      languageCode: z.string(),
      locationName: z.string().optional(),
      jobs: z.array(jobSchema).optional(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: Args, context) => {
    const market = resolveMarket(args, context.project);
    if (args.locationName) {
      await assertLocalResearchLocation(market.locationCode, args.locationName);
    }
    const query = {
      keyword: args.keyword,
      ...market,
      locationName: args.locationName,
      radiusKm: args.radiusKm,
      depth: args.depth ?? DEFAULT_DEPTH,
    };
    const outcome = await readGoogleJobs(context.billing, {
      query,
      receiptKey: await buildCacheKey("mcp:google-jobs", {
        organizationId: context.billing.organizationId,
        projectId: args.projectId,
        ...query,
      }),
    });
    if (outcome.status === "failed") {
      // DataForSEO supports Google Jobs in only a subset of countries (76 of
      // our 211). After locationCode and locationName passed our checks, a
      // provider rejection on either field means Jobs isn't available there.
      const rejectedField =
        outcome.error instanceof AppError
          ? invalidFieldName(outcome.error.message)
          : null;
      if (
        rejectedField === "location_code" ||
        rejectedField === "location_name"
      ) {
        const place =
          args.locationName ??
          LOCATION_OPTIONS.find((option) => option.code === market.locationCode)
            ?.label ??
          String(market.locationCode);
        throw new AppError(
          "VALIDATION_ERROR",
          `Google Jobs is not available for ${place} (location code ${market.locationCode}). DataForSEO supports Google Jobs only in select countries (such as US 2840, UK 2826, Canada 2124, Germany 2276, France 2250, India 2356).`,
        );
      }
      throw outcome.error;
    }

    const scope = {
      keyword: args.keyword,
      ...market,
      ...(args.locationName && { locationName: args.locationName }),
    };
    const meta = buildProjectMeta(
      context,
      args.projectId,
      `/p/${args.projectId}`,
    );
    if (outcome.status === "processing") {
      return mcpResponse({
        text: "This search is still running. Wait about a minute, then call search_google_jobs again with the same arguments to collect it at no extra charge.",
        meta,
        structuredContent: { status: "processing", ...scope },
      });
    }

    const jobs = outcome.items.map(toJob);
    const emptyHint = /\bjobs?\b/i.test(args.keyword)
      ? "Try a broader job title, location, or radius."
      : `Try including "jobs" (e.g. "${args.keyword} jobs"), or broaden the location or radius.`;
    return mcpResponse({
      text:
        jobs.length === 0
          ? `Google Jobs returned 0 listings for "${args.keyword}". ${emptyHint} Empty results are not cached, so a retry runs a fresh search.`
          : `${jobs.length} Google Jobs listings for "${args.keyword}":\n${formatMcpTable(jobs, JOB_COLUMNS)}`,
      meta,
      structuredContent: { status: "completed", ...scope, jobs },
    });
  }),
};
