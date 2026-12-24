import { z } from "zod";
import { sortBy } from "remeda";
import { RankTrackingService } from "@/server/features/rank-tracking/services/RankTrackingService";
import {
  isOutOfCreditsRunError,
  isScheduledCheckQueued,
  isUnsupportedLocationRunError,
  QUEUED_CHECK_COPY,
  RANK_CHECK_PROVIDER_ERROR,
  type RankTrackingSkipReason,
} from "@/shared/rank-tracking";
import { mcpResponse } from "@/server/mcp/formatters";
import { buildProjectMeta, withSavedResultLink } from "@/server/mcp/context";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import {
  formatMcpCell,
  formatMcpTable,
  readPath,
  type McpTableColumn,
} from "@/server/mcp/table";
import { projectIdSchema } from "@/server/mcp/schemas";
import { googleSerpUrl } from "@/shared/google-serp-url";

const RANK_RESULT_COLUMNS: McpTableColumn<unknown>[] = [
  // Put the removal id before provider text that may be truncated.
  {
    header: "trackingKeywordId",
    value: (row) => readPath(row, "trackingKeywordId"),
  },
  { header: "keyword", value: (row) => readPath(row, "keyword") },
  { header: "desktop", value: (row) => readPath(row, "desktop", "position") },
  {
    header: "prev (desktop)",
    value: (row) => readPath(row, "desktop", "previousPosition"),
  },
  { header: "mobile", value: (row) => readPath(row, "mobile", "position") },
  {
    header: "prev (mobile)",
    value: (row) => readPath(row, "mobile", "previousPosition"),
  },
  {
    header: "pinned",
    value: (row) => (readPath(row, "pinned") === true ? "yes" : "no"),
  },
  {
    // Both devices resolve to the same page in practice, so one column carries
    // whichever device actually ranked.
    header: "ranking url",
    value: (row) =>
      readPath(row, "desktop", "rankingUrl") ??
      readPath(row, "mobile", "rankingUrl"),
  },
  { header: "google serp", value: (row) => readPath(row, "googleSerpUrl") },
];

function formatLocation(code: unknown, name: unknown): string {
  const codeCell = formatMcpCell(code);
  return typeof name === "string" && name
    ? `${codeCell} · ${formatMcpCell(name)}`
    : codeCell;
}

const CONFIG_COLUMNS: McpTableColumn<unknown>[] = [
  { header: "domain", value: (row) => readPath(row, "domain") },
  {
    // locationName is part of a tracker's uniqueness key — without it two city
    // trackers on the same domain and country are indistinguishable.
    header: "location",
    value: (row) =>
      formatLocation(
        readPath(row, "locationCode"),
        readPath(row, "locationName"),
      ),
  },
  { header: "lang", value: (row) => readPath(row, "languageCode") },
  { header: "devices", value: (row) => readPath(row, "devices") },
  { header: "depth", value: (row) => readPath(row, "serpDepth") },
  { header: "schedule", value: (row) => readPath(row, "scheduleInterval") },
  {
    header: "next check",
    value: (row) =>
      readPath(row, "scheduledCheckQueued") === true
        ? `queued since ${String(readPath(row, "nextCheckAt"))}`
        : readPath(row, "nextCheckAt"),
  },
  { header: "last checked", value: (row) => readPath(row, "lastCheckedAt") },
  { header: "skip reason", value: (row) => readPath(row, "lastSkipReason") },
  { header: "trackerId", value: (row) => readPath(row, "id") },
];

// The stored skip reason is free-form text; every value the writers use has
// a line here.
const SKIP_REASON_TEXT = new Map<string, string>(
  Object.entries({
    plan_required:
      "Scheduled checks are being skipped because rank checks need a paid OpenSEO plan, and this account doesn't have one.",
    insufficient_credits:
      // A refused manual check sets this too, so it can't say "scheduled".
      "Rank checks are being refused because the account ran out of credits; whoami shows the balance.",
    no_keywords:
      "Scheduled checks are being skipped because the tracker has no keywords; add them with add_rank_tracking_keywords.",
  } satisfies Record<RankTrackingSkipReason, string>),
);

/** Why scheduled checks stopped running, since the run line can't show a
 *  check that never started. */
function formatSkipReason(reason: string | null): [string] | null {
  const text = reason ? SKIP_REASON_TEXT.get(reason) : undefined;
  return text ? [text] : null;
}

/**
 * `lastCheckedAt` comes from the newest snapshot, so a run that finished
 * without saving any (e.g. every keyword errored) would otherwise read
 * "never". Report the run's own state instead.
 */
function formatLatestRun(
  run: {
    status: "pending" | "running" | "completed" | "failed";
    completedAt: string | null;
    lastCheckedAt: string | null;
    errorMessage: string | null;
  } | null,
): string {
  if (!run) return "Latest run: never";
  if (run.errorMessage?.startsWith(RANK_CHECK_PROVIDER_ERROR))
    return run.status === "failed"
      ? "Latest run: failed. Our search data provider couldn't return results. Try again later."
      : `Latest run: partial — ${run.errorMessage} Previous positions are shown where available.`;
  if (
    run.status === "failed" &&
    isUnsupportedLocationRunError(run.errorMessage)
  )
    return `Latest run: failed — ${run.errorMessage}`;
  if (run.status === "failed")
    return isOutOfCreditsRunError(run.errorMessage)
      ? "Latest run: failed — INSUFFICIENT_CREDITS"
      : "Latest run: failed. Google's results have been unreliable lately, so positions below are from the last completed check.";
  const finishedAt = run.completedAt ?? run.lastCheckedAt;
  // A completed run carries an error message only when some keyword/device
  // checks got no result; those keywords keep their previous position.
  if (run.status === "completed" && run.errorMessage)
    return `Latest run: partial${finishedAt ? ` (${finishedAt})` : ""} — ${run.errorMessage.replace(/\.$/, "")}. Google's results have been unreliable lately, so some keywords show their previous position.`;
  if (run.status === "completed")
    return `Latest run: ${finishedAt ?? "completed"}`;
  return `Latest run: ${run.status}. A check reads every keyword several times, so it can take up to 2 hours. Positions below are from the last completed check until then.`;
}

const inputSchema = {
  projectId: projectIdSchema,
  trackerId: z
    .string()
    .uuid()
    .optional()
    .describe(
      "Rank tracker config ID. If omitted, lists all rank trackers in the project.",
    ),
  offset: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Keyword row offset when trackerId is provided. Defaults to 0."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(1000)
    .optional()
    .describe(
      "Keyword rows per page when trackerId is provided. Defaults to 100. Lower this if the text is truncated.",
    ),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

export const getRankTrackerTool = {
  name: "get_rank_tracker",
  config: {
    title: "Get rank tracker",
    description:
      "Read a project's rank trackers and their latest Google positions. Without trackerId, lists every tracker in the project. With trackerId, returns its config and a page of the latest keyword positions, pinned keywords first, each with the trackingKeywordId used for removals and pins and a googleSerpUrl that opens a live Google search for the keyword in its market; use offset and limit for more keywords. lastCheckedAt shows how fresh a position is; scheduledCheckQueued means a scheduled check is past its time and waiting to start, which it does on its own. A null position means the domain was not found in the results the check returned, which can be fewer than serpDepth, so it does not prove the domain ranks below serpDepth. Uses no credits. When no tracker exists, use create_rank_tracker; to manage one, use add_rank_tracking_keywords, remove_rank_tracking_keywords, pin_rank_tracking_keywords, run_rank_tracker, set_rank_tracker_schedule, or archive_rank_tracker; for positions over time, use get_rank_history. For a local business's Google Maps grid ranks, use get_local_rank_tracker.",
    inputSchema,
    outputSchema: z
      .object({
        configs: z.array(looseObjectOutputSchema).optional(),
        config: looseObjectOutputSchema.optional(),
        results: z
          .object({
            rows: z.array(looseObjectOutputSchema),
            totalCount: z.number().int().nonnegative(),
            offset: z.number().int().nonnegative(),
            limit: z.number().int().positive(),
            nextOffset: z.number().int().nonnegative().nullable(),
            run: z
              .object({
                id: z.string(),
                lastCheckedAt: z.string().nullable(),
                completedAt: z.string().nullable(),
                status: z.enum(["pending", "running", "completed", "failed"]),
                errorMessage: z.string().nullable(),
              })
              // Cached client schemas must tolerate new run fields too;
              // passthrough on the parent results object is not recursive.
              .passthrough()
              .nullable(),
          })
          .passthrough()
          .optional(),
        ...optionalMetaOutputSchema,
      })
      .passthrough(),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: Args, context) => {
    if (!args.trackerId) {
      const configs = await RankTrackingService.getConfigs(
        args.projectId,
        context.project.domain,
      );
      const text =
        configs.length === 0
          ? "No rank trackers configured for this project."
          : [
              `Rank trackers (${configs.length}):`,
              formatMcpTable(configs, CONFIG_COLUMNS),
              ...(configs.some((config) => config.scheduledCheckQueued)
                ? [
                    "A queued check will start on its own when we have capacity; nothing needs fixing.",
                  ]
                : []),
            ].join("\n");
      return mcpResponse({
        text,
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/rank-tracking`,
        ),
        structuredContent: { configs },
      });
    }

    const tracker = await RankTrackingService.getTracker(
      args.trackerId,
      args.projectId,
    );
    const { results } = tracker;
    const runStatus = results.run?.status;
    const config = {
      ...tracker.config,
      scheduledCheckQueued: isScheduledCheckQueued(
        tracker.config,
        runStatus === "pending" || runStatus === "running",
        Date.now(),
      ),
    };
    const offset = args.offset ?? 0;
    const limit = args.limit ?? 100;
    // Pinned keywords first, as in the app's keyword table; the stable
    // tiebreakers keep offset pages from overlapping.
    const rows = sortBy(
      results.rows,
      (row) => (row.pinned ? 0 : 1),
      (row) => row.keyword,
      (row) => row.trackingKeywordId,
    )
      .slice(offset, offset + limit)
      .map((row) => ({
        ...row,
        googleSerpUrl: googleSerpUrl(row.keyword, config),
      }));
    const totalCount = results.rows.length;
    const nextOffset =
      offset + rows.length < totalCount ? offset + rows.length : null;
    const text = [
      `Tracker ${config.id} (${config.domain}):`,
      `Keyword page: offset=${offset}, limit=${limit}, ${rows.length} of ${totalCount} rows.${nextOffset !== null ? ` Next page: offset=${nextOffset}.` : ""} If text is truncated, repeat offset=${offset} with a smaller limit.`,
      `Schedule: ${config.scheduleInterval}, devices: ${config.devices}, depth: ${config.serpDepth}, location: ${formatLocation(config.locationCode, config.locationName)}, lang: ${config.languageCode}`,
      formatLatestRun(results.run),
      ...(config.scheduledCheckQueued
        ? [
            `Scheduled check: queued since ${config.nextCheckAt}. ${QUEUED_CHECK_COPY} Nothing needs fixing.`,
          ]
        : []),
      ...(formatSkipReason(config.lastSkipReason) ??
        (totalCount > 0 && !results.run
          ? [
              config.scheduleInterval === "manual"
                ? "No check has run yet, so blank positions don't mean unranked; they fill in after a check with run_rank_tracker."
                : "No check has run yet, so blank positions don't mean unranked; the first scheduled check fills them in.",
            ]
          : [])),
      `Keywords (${totalCount}):`,
      totalCount === 0
        ? "No keywords tracked yet."
        : rows.length === 0
          ? "No keywords at this offset."
          : formatMcpTable(rows, RANK_RESULT_COLUMNS),
    ].join("\n");
    const trackerPath = `/p/${args.projectId}/rank-tracking/${args.trackerId}`;
    return mcpResponse({
      text: withSavedResultLink(text, context, trackerPath),
      meta: buildProjectMeta(context, args.projectId, trackerPath),
      structuredContent: {
        config,
        results: { ...results, rows, totalCount, offset, limit, nextOffset },
      },
    });
  }),
};
