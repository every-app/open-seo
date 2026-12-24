import { z } from "zod";
import { groupBy } from "remeda";
import { LocalSeoService } from "@/server/features/local-seo/services/LocalSeoService";
import { buildProjectMeta, withSavedResultLink } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import { formatMcpTable, type McpTableColumn } from "@/server/mcp/table";
import {
  isLocalScanActive,
  localGridLocation,
  LocalPointStatus,
  LocalScanStatus,
} from "@/shared/local-seo";

const inputSchema = {
  projectId: projectIdSchema,
  trackerId: z
    .string()
    .uuid()
    .optional()
    .describe(
      "Local SEO tracker ID. If omitted, lists all tracked businesses in the project.",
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
    .max(500)
    .optional()
    .describe(
      "Keyword rows per page when trackerId is provided. Defaults to 50. Lower this if the text is truncated.",
    ),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

type TrackerData = Awaited<ReturnType<typeof LocalSeoService.getTracker>>;
type TrackerRow = TrackerData["tracker"];
type CheckRow = TrackerData["checks"][number];
type ScanPoint = Awaited<
  ReturnType<typeof LocalSeoService.getScanPoints>
>[number];

const pointSchema = z.object({
  row: z.number().int(),
  col: z.number().int(),
  latitude: z.number(),
  longitude: z.number(),
  status: z.enum(LocalPointStatus),
  rank: z.number().int().nullable(),
});

const keywordCheckSchema = z.object({
  checkId: z.string(),
  checkedAt: z.string(),
  status: z.enum(LocalScanStatus),
  averageRank: z.number().nullable(),
  top3Percent: z.number().nullable(),
  points: z.array(pointSchema.passthrough()),
});

type KeywordCheck = z.infer<typeof keywordCheckSchema>;

const TRACKER_COLUMNS: McpTableColumn<TrackerRow>[] = [
  { header: "business", value: (row) => row.title },
  { header: "address", value: (row) => row.address },
  { header: "grid name", value: (row) => row.gridName },
  { header: "Google Maps location", value: localGridLocation },
  { header: "grid", value: (row) => `${row.gridSize}×${row.gridSize}` },
  { header: "spacing km", value: (row) => row.spacingKm },
  { header: "schedule", value: (row) => row.scheduleInterval },
  { header: "trackerId", value: (row) => row.id },
];

/** Checks that saved results: a failed check has none to read. */
function isFinished(check: CheckRow) {
  return (
    check.status === LocalScanStatus.Completed ||
    check.status === LocalScanStatus.Partial
  );
}

function keywordCheck(
  data: TrackerData,
  pointsByScan: Partial<Record<string, ScanPoint[]>>,
  check: CheckRow | undefined,
  keywordId: string,
): KeywordCheck | null {
  const scan = data.scans.find(
    (row) => row.checkId === check?.id && row.keywordId === keywordId,
  );
  if (!check || !scan) return null;
  return {
    checkId: check.id,
    checkedAt: check.createdAt,
    status: scan.status,
    averageRank: scan.summary?.averageRank ?? null,
    top3Percent: scan.summary?.top3Percent ?? null,
    points: (pointsByScan[scan.id] ?? []).map((point) => ({
      row: point.row,
      col: point.col,
      latitude: point.latitude,
      longitude: point.longitude,
      status: point.status,
      rank: point.rank,
    })),
  };
}

function formatTime(iso: string) {
  return `${iso.replace("T", " ").slice(0, 16)} UTC`;
}

function pointCell(point: KeywordCheck["points"][number]) {
  if (point.status === LocalPointStatus.Pending) return "…";
  if (point.status === LocalPointStatus.Failed) return "×";
  return point.rank === null ? "—" : String(point.rank);
}

function checkLines(label: string, check: KeywordCheck | null) {
  if (!check) return [`  ${label}: no finished check`];
  const rows = groupBy(check.points, (point) => point.row);
  return [
    `  ${label}: ${formatTime(check.checkedAt)} (${check.status}), average rank where found ${check.averageRank ?? "—"}, top 3 at ${check.top3Percent ?? "—"}% of points`,
    ...Object.entries(rows).map(
      ([row, points]) =>
        `    row ${row}: ${points.map((point) => pointCell(point)).join(" ")}`,
    ),
  ];
}

export const getLocalRankTrackerTool = {
  name: "get_local_rank_tracker",
  config: {
    title: "Get Local SEO tracker",
    description:
      "Read a project's Local SEO trackers and their saved map-grid ranks. Without trackerId, lists every tracked business in the project. With trackerId, returns the business and a page of its keywords, each with its latest and previous finished check (completed or partial) and the rank at every grid pin; use offset and limit for more keywords. Pins are listed by row and column; row 0 is the northern edge and column 0 the western edge. A null rank (— in text) means the business was not in the results at that pin; × means the search failed there. Check times are UTC. Starts no rank checks and uses no OpenSEO credits. If enabled, Google Maps can bill for looking up each saved grid center’s city. To buy a new grid instead, use get_local_rank_grid. For a domain's Google positions, use get_rank_tracker.",
    inputSchema,
    outputSchema: z
      .object({
        trackers: z.array(looseObjectOutputSchema).optional(),
        tracker: looseObjectOutputSchema.optional(),
        results: z
          .object({
            rows: z.array(
              z
                .object({
                  keywordId: z.string(),
                  keyword: z.string(),
                  latest: keywordCheckSchema.passthrough().nullable(),
                  previous: keywordCheckSchema.passthrough().nullable(),
                })
                .passthrough(),
            ),
            totalCount: z.number().int().nonnegative(),
            offset: z.number().int().nonnegative(),
            limit: z.number().int().positive(),
            nextOffset: z.number().int().nonnegative().nullable(),
            checkRunning: z.boolean(),
          })
          .passthrough()
          .optional(),
        ...optionalMetaOutputSchema,
      })
      .passthrough(),
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: Args, context) => {
    const reader = { projectId: args.projectId, userId: context.auth.userId };
    if (!args.trackerId) {
      const trackers = await LocalSeoService.listTrackers(reader);
      const text =
        trackers.length === 0
          ? "No Local SEO trackers in this project."
          : `Local SEO trackers (${trackers.length}):\n${formatMcpTable(
              trackers,
              TRACKER_COLUMNS,
            )}`;
      return mcpResponse({
        text,
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/local-seo`,
        ),
        structuredContent: { trackers },
      });
    }

    const data = await LocalSeoService.getTracker(reader, args.trackerId);
    const { tracker } = data;
    const offset = args.offset ?? 0;
    const limit = args.limit ?? 50;
    // Keywords come sorted by name, as in the app's keyword table.
    const keywords = data.keywords.slice(offset, offset + limit);
    // Checks come newest first.
    const [latest, previous] = data.checks.filter(isFinished);
    const pageKeywordIds = new Set(keywords.map((keyword) => keyword.id));
    const scanIds = data.scans
      .filter(
        (scan) =>
          pageKeywordIds.has(scan.keywordId) &&
          (scan.checkId === latest?.id || scan.checkId === previous?.id),
      )
      .map((scan) => scan.id);
    const pointsByScan = groupBy(
      await LocalSeoService.getScanPoints(args.projectId, scanIds),
      (point) => point.scanId,
    );
    const rows = keywords.map((keyword) => ({
      keywordId: keyword.id,
      keyword: keyword.keyword,
      latest: keywordCheck(data, pointsByScan, latest, keyword.id),
      previous: keywordCheck(data, pointsByScan, previous, keyword.id),
    }));
    const totalCount = data.keywords.length;
    const nextOffset =
      offset + rows.length < totalCount ? offset + rows.length : null;
    const checkRunning = data.checks.some((check) =>
      isLocalScanActive(check.status),
    );

    const text = [
      `Tracker ${tracker.id} (${tracker.title}${tracker.address ? `, ${tracker.address}` : ""}):`,
      `Keyword page: offset=${offset}, limit=${limit}, ${rows.length} of ${totalCount} rows.${nextOffset !== null ? ` Next page: offset=${nextOffset}.` : ""} If text is truncated, repeat offset=${offset} with a smaller limit.`,
      `Grid${tracker.gridName ? ` (${tracker.gridName})` : ""}: ${tracker.gridSize}×${tracker.gridSize}, ${tracker.spacingKm} km apart, centered at ${tracker.latitude},${tracker.longitude}${tracker.gridCity ? ` (Google Maps: ${tracker.gridCity})` : ""}`,
      `Schedule: ${tracker.scheduleInterval}${tracker.scheduleInterval !== "manual" && tracker.nextCheckAt ? ` · next check ${formatTime(tracker.nextCheckAt)}` : ""}${tracker.lastSkipReason ? ` · last check skipped (${tracker.lastSkipReason})` : ""}`,
      `Latest finished check: ${latest ? `${formatTime(latest.createdAt)} (${latest.status})` : "never"}${checkRunning ? ". A check is running now." : ""}`,
      "Pins: rank; — = not in the results; × = search failed; … = not searched yet.",
      `Keywords (${totalCount}):`,
      ...(totalCount === 0
        ? ["No keywords tracked yet."]
        : rows.length === 0
          ? ["No keywords at this offset."]
          : rows.flatMap((row) => [
              `- ${row.keyword}`,
              ...checkLines("latest", row.latest),
              ...checkLines("previous", row.previous),
            ])),
    ].join("\n");

    const trackerPath = `/p/${args.projectId}/local-seo/${args.trackerId}`;
    return mcpResponse({
      text: withSavedResultLink(text, context, trackerPath),
      meta: buildProjectMeta(context, args.projectId, trackerPath),
      structuredContent: {
        tracker,
        results: { rows, totalCount, offset, limit, nextOffset, checkRunning },
      },
    });
  }),
};
