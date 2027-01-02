/* eslint-disable max-lines -- all analytics MCP tools are intentionally kept in one module */
import { z } from "zod";
import { pageMetadataText, savedPageMetadata } from "./page-metadata";
import { Ga4MeasurementHealthService } from "@/server/features/ga4/services/Ga4MeasurementHealthService";
import { OVERVIEW_METRICS } from "@/server/features/ga4/services/Ga4ReportDefinitions";
import type { Ga4DataTruncationReason } from "@/server/lib/ga4Client";
import { Ga4OrganicOverviewService } from "@/server/features/ga4/services/Ga4OrganicOverviewService";
import {
  GSC_API_DISABLED_MESSAGE,
  GscApiError,
  GscNotConnectedError,
  GscTokenError,
} from "@/server/lib/gscErrors";
import {
  Ga4ReportingService,
  type Ga4ReportInput,
  type Ga4ReportResult,
} from "@/server/features/ga4/services/Ga4ReportingService";
import {
  ANALYTICS_RECONNECT_CODES,
  AnalyticsErrorCode,
  AnalyticsReportError,
} from "@/server/lib/analyticsErrors";
import { AnalyticsConnectionService } from "@/server/features/analytics/services/AnalyticsConnectionService";
import {
  PosthogReportingService,
  type PosthogOverviewResult,
} from "@/server/features/posthog/services/PosthogReportingService";
import { BusinessValueMetric } from "@/server/features/analytics/analyticsProviderAdapters";
import type { pagedReport } from "@/server/features/analytics/keyProviderReports";
import {
  PlausibleReportingService,
  type PlausibleOverviewResult,
} from "@/server/features/plausible/services/PlausibleReportingService";
import {
  SimpleAnalyticsReportingService,
  type SimpleAnalyticsOverviewResult,
} from "@/server/features/simpleAnalytics/services/SimpleAnalyticsReportingService";
import {
  UmamiReportingService,
  type UmamiOverviewResult,
} from "@/server/features/umami/services/UmamiReportingService";
import {
  ANALYTICS_PROVIDER_LABELS,
  AnalyticsProvider,
  type ApiKeyAnalyticsProvider,
} from "@/shared/analytics";
import { SearchOpportunityService } from "@/server/features/analytics/services/SearchOpportunityService";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { looseObjectOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import {
  formatMcpCell,
  formatMcpTable,
  percentCell,
  positionCell,
  readPath,
  truncatedCell,
  type McpTableColumn,
} from "@/server/mcp/table";
import { buildDashboardUrl } from "@/server/mcp/urls";

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .describe("Inclusive YYYY-MM-DD date. Provide both startDate and endDate.");

const commonAnalyticsInputSchema = {
  projectId: projectIdSchema,
  startDate: dateSchema.optional(),
  endDate: dateSchema.optional(),
  limit: z.number().int().min(1).max(1_000).optional().default(100),
  offset: z.number().int().min(0).optional().default(0),
} as const;

const errorDetailSchema = z
  .object({
    code: z.string(),
    message: z.string(),
    retryAfterSeconds: z.number().nullable().optional(),
    actionUrl: z.string().optional(),
  })
  .passthrough();

// The MCP SDK can only publish and validate a top-level object schema — a
// discriminated union normalizes to undefined, which drops the schema from
// tools/list and crashes output validation. So the ok/error branches share
// one object, with the per-status required fields enforced by a refinement.
function analyticsEnvelopeSchema(okShape: Record<string, z.ZodType>) {
  const requiredOkFields = Object.entries(okShape)
    .filter(([, field]) => !field.safeParse(undefined).success)
    .map(([key]) => key);
  const optionalShape = Object.fromEntries(
    Object.entries(okShape).map(([key, field]) => [key, field.optional()]),
  );
  return z
    .object({
      status: z.enum(["ok", "error"]),
      ...optionalShape,
      error: errorDetailSchema.optional(),
    })
    .passthrough()
    .superRefine((value, ctx) => {
      if (value.status === "error") {
        if (value.error === undefined) {
          ctx.addIssue({
            code: "custom",
            path: ["error"],
            message: "error is required when status is error",
          });
        }
        return;
      }
      for (const key of requiredOkFields) {
        if ((value as Record<string, unknown>)[key] === undefined) {
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: `${key} is required when status is ok`,
          });
        }
      }
    });
}

// GA4 adds reportMetadata, quota and diagnostics; PostHog adds the
// definition of what it counted (organic search, conversions).
const reportOutputSchema = analyticsEnvelopeSchema({
  source: looseObjectOutputSchema,
  request: looseObjectOutputSchema,
  rowCount: z.number(),
  totalRowCount: z.number(),
  rows: z.array(z.record(z.string(), z.unknown())),
  pageInfo: looseObjectOutputSchema,
  definition: z.string().nullable().optional(),
  reportMetadata: looseObjectOutputSchema.optional(),
  warnings: z.array(z.string()),
  quota: looseObjectOutputSchema.nullable().optional(),
  comparison: looseObjectOutputSchema.optional(),
  ecommerceActivity: looseObjectOutputSchema.optional(),
  siteSearchActivity: looseObjectOutputSchema.optional(),
  diagnostics: z.array(looseObjectOutputSchema).optional(),
  diagnosticCoverage: looseObjectOutputSchema.optional(),
});

const overviewOutputSchema = analyticsEnvelopeSchema({
  source: looseObjectOutputSchema,
  request: looseObjectOutputSchema,
  current: looseObjectOutputSchema.nullable(),
  previous: looseObjectOutputSchema.nullable(),
  comparison: looseObjectOutputSchema,
  trend: z.array(z.record(z.string(), z.unknown())),
  definition: z.string().nullable().optional(),
  diagnostics: z.array(looseObjectOutputSchema).optional(),
  reportMetadata: looseObjectOutputSchema.optional(),
  warnings: z.array(z.string()),
  quota: looseObjectOutputSchema.nullable().optional(),
});

const measurementHealthOutputSchema = analyticsEnvelopeSchema({
  source: looseObjectOutputSchema,
  summary: looseObjectOutputSchema,
  issues: z.array(z.string()),
  webStreams: z.array(z.record(z.string(), z.unknown())),
  otherStreams: z.array(z.record(z.string(), z.unknown())),
  keyEvents: z.array(z.record(z.string(), z.unknown())),
  customDefinitions: looseObjectOutputSchema,
});

const opportunityOutputSchema = analyticsEnvelopeSchema({
  source: looseObjectOutputSchema,
  request: looseObjectOutputSchema,
  rowCount: z.number(),
  totalCandidateRows: z.number(),
  rows: z.array(z.record(z.string(), z.unknown())),
  scoring: looseObjectOutputSchema,
  coverage: looseObjectOutputSchema,
  truncated: looseObjectOutputSchema,
  warnings: z.array(z.string()),
  reportMetadata: looseObjectOutputSchema.optional(),
  quota: looseObjectOutputSchema.nullable().optional(),
});

type ProjectContext = {
  auth: { organizationId: string };
  baseUrl: string;
  project: unknown;
};

type ProjectArgs = { projectId: string };

// Error codes arrive as strings from GA4, PostHog and Search Console alike.
const RECONNECT_CODES: ReadonlySet<string> = ANALYTICS_RECONNECT_CODES;

function actionUrl(
  baseUrl: string,
  projectId: string,
  code: string,
): string | undefined {
  if (RECONNECT_CODES.has(code)) {
    return buildDashboardUrl(
      baseUrl,
      `/p/${projectId}/settings/integrations#analytics`,
    );
  }
  if (code.startsWith("gsc_")) {
    return buildDashboardUrl(baseUrl, `/p/${projectId}/search-performance`);
  }
  return undefined;
}

function errorResponse(
  args: ProjectArgs,
  context: ProjectContext,
  error: unknown,
) {
  let code: string;
  let message: string;
  let retryAfterSeconds: number | null | undefined;
  if (error instanceof AnalyticsReportError) {
    code = error.code;
    message = error.message;
    retryAfterSeconds = error.retryAfterSeconds;
  } else if (error instanceof GscNotConnectedError) {
    code = "gsc_not_connected";
    message = "Search Console is not connected for this project.";
  } else if (error instanceof GscApiError && error.apiDisabled) {
    code = "gsc_api_disabled";
    message = GSC_API_DISABLED_MESSAGE;
  } else if (
    error instanceof GscTokenError ||
    (error instanceof GscApiError && [401, 403].includes(error.status))
  ) {
    code = "gsc_reconnect_required";
    message = "The Search Console connection has expired or was revoked.";
  } else if (error instanceof GscApiError) {
    code = "gsc_upstream_unavailable";
    message = "Search Console reporting is temporarily unavailable.";
  } else {
    throw error;
  }
  const url = actionUrl(context.baseUrl, args.projectId, code);
  return mcpResponse({
    text: `${message}${url ? ` Continue here: ${url}` : ""}`,
    meta: buildProjectMeta(context, args.projectId),
    structuredContent: {
      status: "error",
      error: {
        code,
        message,
        retryAfterSeconds,
        actionUrl: url,
      },
    },
  });
}

type Ga4ReportRow = Ga4ReportResult["rows"][number];
type Ga4ComparisonRow = NonNullable<
  Ga4ReportResult["comparison"]
>["rows"][number];
type Ga4OverviewResult = Awaited<
  ReturnType<typeof Ga4OrganicOverviewService.getOrganicOverview>
>;
type Ga4TrendRow = Ga4OverviewResult["trend"][number];
type Ga4MeasurementHealthResult = Awaited<
  ReturnType<typeof Ga4MeasurementHealthService.getMeasurementHealth>
>;
type SearchOpportunityResult = Awaited<
  ReturnType<typeof SearchOpportunityService.getOpportunities>
>;
type SearchOpportunityRow = SearchOpportunityResult["rows"][number];

// Comparison rows come from a complete (unpaginated) report, so cap what the
// text block renders. Rows arrive in current-report order, which GA4 sorts by
// the report's order metric, so the first rows are the largest ones.
const COMPARISON_ROW_LIMIT = 50;

/** Leading newline so callers can concatenate sections directly. */
function section<T>(
  label: string,
  rows: readonly T[],
  columns: readonly McpTableColumn<T>[],
): string {
  if (rows.length === 0) return "";
  return `\n${label}:\n${formatMcpTable(rows, columns)}`;
}

// Diagnostics are built per report kind, so their element type is a union of
// record shapes; read the shared fields by path.
function diagnosticsSection(diagnostics: readonly unknown[]): string {
  return section("Diagnostics", diagnostics, [
    { header: "severity", value: (row) => readPath(row, "severity") },
    { header: "code", value: (row) => readPath(row, "code") },
    { header: "message", value: (row) => readPath(row, "message") },
    {
      header: "evidence",
      value: (row) => readPath(row, "evidence"),
      format: truncatedCell(160),
    },
  ]);
}

function deltaCell(value: unknown): string {
  const current = formatMcpCell(readPath(value, "current"));
  const previous = formatMcpCell(readPath(value, "previous"));
  const percent = readPath(value, "percentChange");
  const change =
    typeof percent === "number" && Number.isFinite(percent)
      ? ` (${percent > 0 ? "+" : ""}${percentCell(percent)})`
      : "";
  return `${current} vs ${previous}${change}`;
}

function comparisonSection(comparison: Ga4ReportResult["comparison"]): string {
  if (!comparison) return "";
  // A requested comparison that came back empty must still be distinguishable
  // from one that was never requested.
  if (comparison.rows.length === 0) {
    return "\nPrevious-period comparison returned no rows.";
  }
  const rows = comparison.rows.slice(0, COMPARISON_ROW_LIMIT);
  const truncated =
    comparison.rows.length > rows.length
      ? `, top ${rows.length} of ${comparison.rows.length} rows`
      : "";
  const range = comparison.previousDateRange;
  const columns: McpTableColumn<Ga4ComparisonRow>[] = [
    ...comparison.dimensions.map(
      (dimension): McpTableColumn<Ga4ComparisonRow> => ({
        header: dimension,
        value: (row) => row.dimensions[dimension],
      }),
    ),
    ...comparison.metrics.map((metric): McpTableColumn<Ga4ComparisonRow> => ({
      header: metric,
      value: (row) => row.metrics[metric],
      format: deltaCell,
    })),
  ];
  return section(
    `Compared with ${range.startDate} through ${range.endDate} (current vs previous${truncated})`,
    rows,
    columns,
  );
}

// These four MCP tools accept channel=all. landing_pages is Organic Search
// only and has no channel argument.
const CHANNEL_SELECTABLE_REPORTS = new Set<
  Ga4ReportResult["request"]["reportKind"]
>([
  "page_performance",
  "key_events",
  "ecommerce_performance",
  "audience_breakdown",
]);

function reportTableColumns(
  result: Ga4ReportResult,
): McpTableColumn<Ga4ReportRow>[] {
  return [...result.request.dimensions, ...result.request.metrics].map(
    (key) => ({
      header: key,
      value: (row) => row[key],
    }),
  );
}

function emptyOrganicHint(result: Ga4ReportResult): string {
  if (
    result.totalRowCount !== 0 ||
    result.request.channel !== "organic_search"
  ) {
    return "";
  }
  return CHANNEL_SELECTABLE_REPORTS.has(result.request.reportKind)
    ? " This report is filtered to Organic Search. Pass channel=all to include every channel."
    : " This report is limited to Organic Search.";
}

function endDateClampNote(result: {
  warnings: string[];
  request: { resolvedDateRange: { endDate: string } };
}) {
  return result.warnings.includes("end_date_clamped")
    ? ` The requested endDate was moved back to ${result.request.resolvedDateRange.endDate}, the last complete Analytics day.`
    : "";
}

function truncationNote(reasons: Ga4DataTruncationReason[]) {
  // The overview's totals and trend can carry the same warning.
  const notes = new Set<string>();
  for (const reason of reasons) {
    const ranges = reason.dataTruncationDateRanges
      ?.map(({ startDate, endDate }) => `${startDate} through ${endDate}`)
      .join(", ");
    const dates = ranges
      ? ` for ${ranges}`
      : reason.dataTruncationDate
        ? ` before ${reason.dataTruncationDate}`
        : "";
    const explanation = reason.dataTruncationMessage
      ? `. ${formatMcpCell(reason.dataTruncationMessage)}`
      : reason.dataTruncationType
        ? ` (${formatMcpCell(reason.dataTruncationType)}).`
        : ".";
    notes.add(` Google omitted data${dates}${explanation}`);
  }
  return [...notes].join("");
}

function reportText(label: string, result: Ga4ReportResult) {
  const range = result.request.resolvedDateRange;
  const omitted = truncationNote([
    ...result.reportMetadata.dataTruncationReasons,
    ...(result.comparison?.reportMetadata.previous.dataTruncationReasons ?? []),
  ]);
  const limited =
    omitted ||
    (result.reportMetadata.hasLimitedData
      ? " Google marked this report as limited; inspect reportMetadata."
      : "");
  const paginate = result.pageInfo.hasMore
    ? " More rows are available; call again with offset to page through them."
    : "";
  const summary = `${label}: ${result.rowCount} of ${result.totalRowCount} rows for ${range.startDate} through ${range.endDate}.${endDateClampNote(result)}${limited}${emptyOrganicHint(result)}${paginate}`;
  const rows =
    result.rows.length === 0
      ? ""
      : `\n${formatMcpTable(result.rows, reportTableColumns(result))}`;
  // Rows stay adjacent to the summary line that counts them; the labelled
  // sections follow so neither table can be mistaken for the other.
  return `${summary}${rows}${diagnosticsSection(result.diagnostics)}${comparisonSection(result.comparison)}`;
}

function trendSection(result: Ga4OverviewResult): string {
  const weekly = result.request.trend === "weekly";
  const dimension = weekly ? "yearWeek" : "date";
  const columns: McpTableColumn<Ga4TrendRow>[] = [
    { header: dimension, value: (row) => row[dimension] },
    ...OVERVIEW_METRICS.map((metric): McpTableColumn<Ga4TrendRow> => ({
      header: metric,
      value: (row) => row[metric],
    })),
  ];
  return section(
    weekly ? "Weekly trend" : "Daily trend",
    result.trend,
    columns,
  );
}

function overviewText(result: Ga4OverviewResult) {
  const range = result.request.resolvedDateRange;
  const previousRange = result.request.previousDateRange;
  const trendTruncated = result.warnings.includes("trend_truncated")
    ? ` The trend was cut at ${result.trend.length} rows; use trend=weekly or a shorter date range for the full series.`
    : "";
  const reasons = result.reportMetadata.reports.flatMap(
    (report) => report.dataTruncationReasons,
  );
  const summary = `Organic overview for ${range.startDate} through ${range.endDate}, compared with ${previousRange.startDate} through ${previousRange.endDate}.${endDateClampNote(result)}${truncationNote(reasons)}${trendTruncated}`;
  if (!result.current) {
    return `${summary} No Organic Search rows for this date range.`;
  }
  const rows = OVERVIEW_METRICS.map((metric) => ({
    metric,
    current: result.current[metric] ?? null,
    previous: result.previous?.[metric] ?? null,
  }));
  const totals = formatMcpTable(rows, [
    { header: "metric", value: (row) => row.metric },
    { header: "current", value: (row) => row.current },
    { header: "previous", value: (row) => row.previous },
  ]);
  const sessions = result.current.sessions;
  const previousSessions = result.previous?.sessions;
  const sessionDrop =
    typeof sessions === "number" &&
    typeof previousSessions === "number" &&
    previousSessions > 0
      ? (previousSessions - sessions) / previousSessions
      : 0;
  const dropHint =
    reasons.length === 0 && sessionDrop >= 0.2
      ? `\nOrganic sessions fell ${Math.round(sessionDrop * 100)}% from the previous period. Call get_analytics_organic_landing_pages with each period's startDate and endDate to find the pages that lost them.`
      : "";
  return `${summary}\n${totals}${dropHint}${diagnosticsSection(result.diagnostics)}${trendSection(result)}`;
}

const OPPORTUNITY_SEARCH_COLUMNS: McpTableColumn<SearchOpportunityRow>[] = [
  { header: "score", value: (row) => row.score },
  { header: "page", value: (row) => row.page },
  { header: "position", value: (row) => row.position, format: positionCell },
  { header: "impressions", value: (row) => row.impressions },
  { header: "clicks", value: (row) => row.clicks },
  { header: "CTR", value: (row) => row.ctr, format: percentCell },
  { header: "sessions", value: (row) => row.analytics?.sessions },
];
const OPPORTUNITY_ANALYTICS_COLUMNS: Record<
  AnalyticsProvider,
  McpTableColumn<SearchOpportunityRow>[]
> = {
  [AnalyticsProvider.GoogleAnalytics]: [
    { header: "keyEvents", value: (row) => row.analytics?.keyEvents },
    { header: "engagementRate", value: (row) => row.analytics?.engagementRate },
  ],
  [AnalyticsProvider.PostHog]: [
    { header: "bounceRate", value: (row) => row.analytics?.bounceRate },
  ],
  [AnalyticsProvider.Umami]: [
    { header: "visits", value: (row) => row.analytics?.visits },
  ],
  [AnalyticsProvider.SimpleAnalytics]: [
    { header: "visits", value: (row) => row.analytics?.visits },
  ],
  [AnalyticsProvider.Plausible]: [
    { header: "bounceRate", value: (row) => row.analytics?.bounceRate },
  ],
};

const OPPORTUNITY_METRIC_NOTES: Record<
  BusinessValueMetric,
  (sourceName: string) => string
> = {
  [BusinessValueMetric.SessionKeyEventRate]: () => "",
  [BusinessValueMetric.EngagementRate]: () =>
    " Scores use engagement rate because no matched page had key events.",
  [BusinessValueMetric.BounceRate]: (sourceName) =>
    ` ${sourceName}'s landing pages carry no conversions, so scores use bounce rate (lower is better).`,
  [BusinessValueMetric.Visits]: (sourceName) =>
    ` ${sourceName} has no conversion flag or per-page bounce rate for organic visits, so scores use organic visits.`,
};

function opportunityText(result: SearchOpportunityResult) {
  const range = result.request.dateRange;
  const provider = result.source.analytics.provider;
  const sourceName = ANALYTICS_PROVIDER_LABELS[provider].name;
  const emptyAnalytics = result.warnings.includes(
    "analytics_no_organic_landing_pages",
  )
    ? ` ${sourceName} recorded no organic landing pages from ${range.startDate} through ${range.endDate}, so nothing could be matched or scored. If it started collecting data recently, this window may end before its first day of data; pass startDate and endDate inside the days it has data for. The default window ends three days ago to let Search Console data settle.`
    : "";
  const fallback =
    OPPORTUNITY_METRIC_NOTES[result.scoring.businessValueMetric](sourceName);
  const summary = `Search opportunities for ${range.startDate} through ${range.endDate}: ${result.rowCount} returned from ${result.totalCandidateRows} candidates. ${result.coverage.matchedRows} candidates matched ${sourceName} landing pages.${fallback}${emptyAnalytics}`;
  if (result.rows.length === 0) return summary;
  return `${summary}\n${formatMcpTable(result.rows, [
    ...OPPORTUNITY_SEARCH_COLUMNS,
    ...OPPORTUNITY_ANALYTICS_COLUMNS[provider],
    { header: "match", value: (row) => row.joinStatus },
  ])}`;
}

function measurementHealthText(result: Ga4MeasurementHealthResult) {
  const summary = `Measurement health: ${result.summary.webStreamCount} web stream(s), ${result.summary.keyEventCount} key event(s), and ${result.summary.issueCount} diagnostic issue(s).`;
  const issues =
    result.issues.length > 0 ? ` Issues: ${result.issues.join(", ")}.` : "";
  return [
    `${summary}${issues}`,
    section("Web streams", result.webStreams, [
      { header: "streamId", value: (row) => row.streamId },
      { header: "displayName", value: (row) => row.displayName },
      { header: "measurementId", value: (row) => row.measurementId },
      { header: "defaultUri", value: (row) => row.defaultUri },
      {
        header: "enhancedMeasurement",
        value: (row) => row.enhancedMeasurement.streamEnabled,
      },
      {
        header: "siteSearch",
        value: (row) => row.enhancedMeasurement.siteSearchEnabled,
      },
    ]),
    section("Other streams", result.otherStreams, [
      { header: "streamId", value: (row) => row.streamId },
      { header: "type", value: (row) => row.type },
      { header: "displayName", value: (row) => row.displayName },
    ]),
    section("Key events", result.keyEvents, [
      { header: "eventName", value: (row) => row.eventName },
      { header: "countingMethod", value: (row) => row.countingMethod },
      { header: "custom", value: (row) => row.custom ?? false },
    ]),
    section("Custom dimensions", result.customDefinitions.dimensions, [
      { header: "parameterName", value: (row) => row.parameterName },
      { header: "displayName", value: (row) => row.displayName },
      { header: "scope", value: (row) => row.scope },
    ]),
    section("Custom metrics", result.customDefinitions.metrics, [
      { header: "parameterName", value: (row) => row.parameterName },
      { header: "displayName", value: (row) => row.displayName },
      { header: "scope", value: (row) => row.scope },
      { header: "measurementUnit", value: (row) => row.measurementUnit },
    ]),
  ].join("");
}

/**
 * GA4-only reports read the project's analytics only while Google Analytics
 * is its active provider, as the provider-neutral tools do.
 */
async function requireGoogleAnalyticsActive(projectId: string) {
  const analytics =
    await AnalyticsConnectionService.getProjectAnalytics(projectId);
  if (analytics && analytics.provider !== AnalyticsProvider.GoogleAnalytics) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.Ga4NotConnected,
      `${ANALYTICS_PROVIDER_LABELS[analytics.provider].name} is this project's active analytics provider, and this report is available only for Google Analytics. Make Google Analytics active in the project's settings to use it.`,
    );
  }
}

function createAnalyticsReportHandler<TArgs extends ProjectArgs>(
  label: string,
  toInput: (args: TArgs) => Ga4ReportInput,
) {
  return withMcpProjectAuth(async (args: TArgs, context) => {
    try {
      await requireGoogleAnalyticsActive(args.projectId);
      const result = await Ga4ReportingService.runReport(toInput(args));
      return mcpResponse({
        text: reportText(label, result),
        meta: buildProjectMeta(context, args.projectId),
        structuredContent: result,
      });
    } catch (error) {
      return errorResponse(args, context, error);
    }
  });
}

// ---------------------------------------------------------------------------
// Provider-neutral tools. Each reads the project's active analytics provider
// (see AnalyticsConnectionService) and returns that provider's own metrics:
// GA4 sessions and key events, PostHog sessions, Umami and Plausible visits,
// Plausible goals, and custom events where a provider has no conversion flag.
// Each map is keyed by every provider, so adding one means filling in each.
// ---------------------------------------------------------------------------

type ProviderReport = {
  text: string;
  structuredContent: z.infer<ReturnType<typeof analyticsEnvelopeSchema>>;
};

function createProviderHandler<TArgs extends ProjectArgs>(
  reports: Record<AnalyticsProvider, (args: TArgs) => Promise<ProviderReport>>,
) {
  return withMcpProjectAuth(async (args: TArgs, context) => {
    try {
      const analytics = await AnalyticsConnectionService.getProjectAnalytics(
        args.projectId,
      );
      if (!analytics) {
        throw new AnalyticsReportError(
          AnalyticsErrorCode.NotConnected,
          "No analytics provider is connected for this project. Connect one in the project's settings.",
        );
      }
      const report = await reports[analytics.provider](args);
      return mcpResponse({
        text: report.text,
        meta: buildProjectMeta(context, args.projectId),
        structuredContent: report.structuredContent,
      });
    } catch (error) {
      return errorResponse(args, context, error);
    }
  });
}

function googleAnalyticsOnly(
  option: string,
  provider: AnalyticsProvider,
): never {
  throw new AnalyticsReportError(
    AnalyticsErrorCode.OptionUnsupported,
    `${option} is available only for Google Analytics. This project reads ${ANALYTICS_PROVIDER_LABELS[provider].name}; call again without it.`,
  );
}

function definitionNote(definition: string | null) {
  return definition ? `\n${definition}` : "";
}

// Text for reports in the shape the API-key providers return (PostHog's
// reporting service is the reference): the provider's own dimensions and
// metrics, and how it defines organic search.
function sourceLabel(source: { provider: AnalyticsProvider; name: string }) {
  const { name, siteNoun } = ANALYTICS_PROVIDER_LABELS[source.provider];
  return `${name} ${siteNoun} ${source.name}`;
}

type ProviderReportResult = ReturnType<
  typeof pagedReport<ApiKeyAnalyticsProvider>
>;
type ProviderOverviewResult =
  | PosthogOverviewResult
  | UmamiOverviewResult
  | PlausibleOverviewResult
  | SimpleAnalyticsOverviewResult;

function providerReportText(label: string, result: ProviderReportResult) {
  const range = result.request.resolvedDateRange;
  const paginate = result.pageInfo.hasMore
    ? " More rows are available; call again with offset to page through them."
    : "";
  const summary = `${label} from ${sourceLabel(result.source)}: ${result.rowCount} of ${result.totalRowCount} rows for ${range.startDate} through ${range.endDate} (${result.request.timeZone}).${endDateClampNote(result)}${paginate}`;
  const columns = [...result.request.dimensions, ...result.request.metrics].map(
    (key): McpTableColumn<ProviderReportResult["rows"][number]> => ({
      header: key,
      value: (row) => row[key],
    }),
  );
  const rows =
    result.rows.length === 0 ? "" : `\n${formatMcpTable(result.rows, columns)}`;
  return `${summary}${definitionNote(result.definition)}${rows}`;
}

function providerOverviewText(result: ProviderOverviewResult) {
  const range = result.request.resolvedDateRange;
  const previousRange = result.request.previousDateRange;
  const trendTruncated = result.warnings.includes("trend_truncated")
    ? ` The trend was cut at ${result.trend.length} rows; use trend=weekly or a shorter date range for the full series.`
    : "";
  const summary = `Organic overview from ${sourceLabel(result.source)} for ${range.startDate} through ${range.endDate}, compared with ${previousRange.startDate} through ${previousRange.endDate} (${result.request.timeZone}).${endDateClampNote(result)}${trendTruncated}`;
  const metrics = Object.keys(result.comparison);
  const totals = formatMcpTable(
    metrics.map((metric) => ({
      metric,
      current: result.current[metric] ?? null,
      previous: result.previous[metric] ?? null,
    })),
    [
      { header: "metric", value: (row) => row.metric },
      { header: "current", value: (row) => row.current },
      { header: "previous", value: (row) => row.previous },
    ],
  );
  const bucket = result.request.trend === "weekly" ? "weekStart" : "date";
  const trend = section(
    result.request.trend === "weekly" ? "Weekly trend" : "Daily trend",
    result.trend,
    // A trend can carry fewer metrics than the totals (Umami's has visitors).
    [
      bucket,
      ...Object.keys(result.trend[0] ?? {}).filter((key) => key !== bucket),
    ].map((key): McpTableColumn<ProviderOverviewResult["trend"][number]> => ({
      header: key,
      value: (row) => row[key],
    })),
  );
  return `${summary}${definitionNote(result.definition)}\n${totals}${trend}`;
}

const overviewInputSchema = z.strictObject({
  projectId: projectIdSchema,
  startDate: dateSchema.optional(),
  endDate: dateSchema.optional(),
  trend: z.enum(["daily", "weekly"]).optional().default("daily"),
});
type OverviewArgs = z.infer<typeof overviewInputSchema>;

export const getAnalyticsOrganicOverviewTool = {
  name: "get_analytics_organic_overview",
  config: {
    title: "Get analytics organic overview",
    description:
      "Check whether organic search traffic is improving, from the project's active analytics provider: top-line totals compared with an equal-length previous period, plus a daily or weekly trend. Metrics are the provider's own (such as sessions, users and key events), and the result names the provider and how it defines organic search. Uses no credits. For the pages behind the totals, use get_analytics_organic_landing_pages; for other channels, use get_analytics_traffic_acquisition.",
    inputSchema: overviewInputSchema,
    outputSchema: overviewOutputSchema,
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: createProviderHandler<OverviewArgs>({
    [AnalyticsProvider.GoogleAnalytics]: async (args) => {
      const result = await Ga4OrganicOverviewService.getOrganicOverview(args);
      return { text: overviewText(result), structuredContent: result };
    },
    [AnalyticsProvider.PostHog]: async (args) => {
      const result = await PosthogReportingService.getOrganicOverview(args);
      return { text: providerOverviewText(result), structuredContent: result };
    },
    [AnalyticsProvider.Umami]: async (args) => {
      const result = await UmamiReportingService.getOrganicOverview(args);
      return { text: providerOverviewText(result), structuredContent: result };
    },
    [AnalyticsProvider.Plausible]: async (args) => {
      const result = await PlausibleReportingService.getOrganicOverview(args);
      return { text: providerOverviewText(result), structuredContent: result };
    },
    [AnalyticsProvider.SimpleAnalytics]: async (args) => {
      const result =
        await SimpleAnalyticsReportingService.getOrganicOverview(args);
      return { text: providerOverviewText(result), structuredContent: result };
    },
  }),
};

const landingPageInputSchema = z.strictObject(commonAnalyticsInputSchema);
type LandingPageArgs = z.infer<typeof landingPageInputSchema>;

export const getAnalyticsOrganicLandingPagesTool = {
  name: "get_analytics_organic_landing_pages",
  config: {
    title: "Get analytics organic landing pages",
    description:
      "Get the landing pages that receive organic search traffic, from the project's active analytics provider, with each page's metrics in that provider's own terms (such as engagement or bounce rate, and conversions and revenue where it tracks them). Defaults to the last 28 complete days in the source's time zone. Uses no credits. For these pages joined with Search Console rankings, use get_search_opportunities.",
    inputSchema: landingPageInputSchema,
    outputSchema: reportOutputSchema,
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: createProviderHandler<LandingPageArgs>({
    [AnalyticsProvider.GoogleAnalytics]: async (args) => {
      const result = await Ga4ReportingService.runReport({
        ...args,
        kind: "landing_pages",
        channel: "organic_search",
      });
      return {
        text: reportText("Organic landing pages", result),
        structuredContent: result,
      };
    },
    [AnalyticsProvider.PostHog]: async (args) => {
      const result = await PosthogReportingService.getOrganicLandingPages(args);
      return {
        text: providerReportText("Organic landing pages", result),
        structuredContent: result,
      };
    },
    [AnalyticsProvider.Umami]: async (args) => {
      const result = await UmamiReportingService.getOrganicLandingPages(args);
      return {
        text: providerReportText("Organic landing pages", result),
        structuredContent: result,
      };
    },
    [AnalyticsProvider.Plausible]: async (args) => {
      const result =
        await PlausibleReportingService.getOrganicLandingPages(args);
      return {
        text: providerReportText("Organic landing pages", result),
        structuredContent: result,
      };
    },
    [AnalyticsProvider.SimpleAnalytics]: async (args) => {
      const result =
        await SimpleAnalyticsReportingService.getOrganicLandingPages(args);
      return {
        text: providerReportText("Organic landing pages", result),
        structuredContent: result,
      };
    },
  }),
};

const trafficAcquisitionInputSchema = z.strictObject({
  ...commonAnalyticsInputSchema,
  breakdown: z
    .enum(["channel_group", "source_medium", "campaign"])
    .optional()
    .default("channel_group"),
  comparePreviousPeriod: z
    .boolean()
    .optional()
    .default(false)
    .describe("Google Analytics only, with the channel_group breakdown."),
});
type TrafficAcquisitionArgs = z.infer<typeof trafficAcquisitionInputSchema>;

export const getAnalyticsTrafficAcquisitionTool = {
  name: "get_analytics_traffic_acquisition",
  config: {
    title: "Get analytics traffic acquisition",
    description:
      "Compare where a site's traffic comes from, by channel group, source/medium, or campaign, from the project's active analytics provider, in its own metrics. Google Analytics adds an optional previous-period comparison for channel group and attribution diagnostics for source/medium; other providers say when an option isn't available. Uses no credits. For organic search alone, use get_analytics_organic_overview.",
    inputSchema: trafficAcquisitionInputSchema,
    outputSchema: reportOutputSchema,
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: createProviderHandler<TrafficAcquisitionArgs>({
    [AnalyticsProvider.GoogleAnalytics]: async (args) => {
      const result = await Ga4ReportingService.runReport({
        ...args,
        kind: "traffic_acquisition",
        channel: "all",
        acquisitionBreakdown: args.breakdown,
        breakdown: undefined,
      });
      return {
        text: reportText("Traffic acquisition", result),
        structuredContent: result,
      };
    },
    [AnalyticsProvider.PostHog]: async (args) => {
      if (args.comparePreviousPeriod)
        googleAnalyticsOnly("comparePreviousPeriod", AnalyticsProvider.PostHog);
      const result = await PosthogReportingService.getTrafficAcquisition(args);
      return {
        text: providerReportText("Traffic acquisition", result),
        structuredContent: result,
      };
    },
    [AnalyticsProvider.Umami]: async (args) => {
      if (args.comparePreviousPeriod)
        googleAnalyticsOnly("comparePreviousPeriod", AnalyticsProvider.Umami);
      const result = await UmamiReportingService.getTrafficAcquisition(args);
      return {
        text: providerReportText("Traffic acquisition", result),
        structuredContent: result,
      };
    },
    [AnalyticsProvider.Plausible]: async (args) => {
      if (args.comparePreviousPeriod)
        googleAnalyticsOnly(
          "comparePreviousPeriod",
          AnalyticsProvider.Plausible,
        );
      const result =
        await PlausibleReportingService.getTrafficAcquisition(args);
      return {
        text: providerReportText("Traffic acquisition", result),
        structuredContent: result,
      };
    },
    [AnalyticsProvider.SimpleAnalytics]: async (args) => {
      if (args.comparePreviousPeriod)
        googleAnalyticsOnly(
          "comparePreviousPeriod",
          AnalyticsProvider.SimpleAnalytics,
        );
      const result =
        await SimpleAnalyticsReportingService.getTrafficAcquisition(args);
      return {
        text: providerReportText("Traffic acquisition", result),
        structuredContent: result,
      };
    },
  }),
};

const conversionsInputSchema = z.strictObject({
  ...commonAnalyticsInputSchema,
  breakdown: z
    .enum(["event", "event_and_landing_page"])
    .optional()
    .default("event"),
  channel: z
    .enum(["organic_search", "all"])
    .optional()
    .default("organic_search"),
  comparePreviousPeriod: z
    .boolean()
    .optional()
    .default(false)
    .describe("Google Analytics only, with the event breakdown."),
});
type ConversionsArgs = z.infer<typeof conversionsInputSchema>;

export const getAnalyticsConversionsTool = {
  name: "get_analytics_conversions",
  config: {
    title: "Get analytics conversions",
    description:
      "Get conversions by event or by organic landing page, from the project's active analytics provider: its conversion events (Google Analytics key events) with counts and users, and an optional previous-period comparison for the event breakdown where the provider supports it. A provider with no conversion flag returns the project's custom events and says so; decide which are conversions. Organic Search is the default channel. Uses no credits. To check how GA4 key events are set up, use get_google_analytics_measurement_health.",
    inputSchema: conversionsInputSchema,
    outputSchema: reportOutputSchema,
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: createProviderHandler<ConversionsArgs>({
    [AnalyticsProvider.GoogleAnalytics]: async (args) => {
      const result = await Ga4ReportingService.runReport({
        ...args,
        kind: "key_events",
      });
      return {
        text: reportText("Key events", result),
        structuredContent: result,
      };
    },
    [AnalyticsProvider.PostHog]: async (args) => {
      if (args.comparePreviousPeriod)
        googleAnalyticsOnly("comparePreviousPeriod", AnalyticsProvider.PostHog);
      const result = await PosthogReportingService.getConversions(args);
      return {
        text: providerReportText("Custom events", result),
        structuredContent: result,
      };
    },
    [AnalyticsProvider.Umami]: async (args) => {
      if (args.comparePreviousPeriod)
        googleAnalyticsOnly("comparePreviousPeriod", AnalyticsProvider.Umami);
      const result = await UmamiReportingService.getConversions(args);
      return {
        text: providerReportText("Custom events", result),
        structuredContent: result,
      };
    },
    [AnalyticsProvider.Plausible]: async (args) => {
      if (args.comparePreviousPeriod)
        googleAnalyticsOnly(
          "comparePreviousPeriod",
          AnalyticsProvider.Plausible,
        );
      const result = await PlausibleReportingService.getConversions(args);
      return {
        text: providerReportText("Goals", result),
        structuredContent: result,
      };
    },
    [AnalyticsProvider.SimpleAnalytics]: async (args) => {
      if (args.comparePreviousPeriod)
        googleAnalyticsOnly(
          "comparePreviousPeriod",
          AnalyticsProvider.SimpleAnalytics,
        );
      const result = await SimpleAnalyticsReportingService.getConversions(args);
      return {
        text: providerReportText("Events", result),
        structuredContent: result,
      };
    },
  }),
};

/**
 * A provider-neutral tool under the name it had when it read Google Analytics
 * only, so agents and saved prompts that still call that name keep working.
 * Input, output and behavior are the renamed tool's.
 */
export function underOldName<
  T extends { name: string; config: { title: string } },
>(tool: T, oldName: string): T {
  return {
    ...tool,
    name: oldName,
    config: {
      ...tool.config,
      title: `${tool.config.title} (legacy)`,
      description: `The older name for ${tool.name}, with the same input and output. Call ${tool.name} instead.`,
    },
  };
}

const pagePerformanceInputSchema = z.strictObject({
  ...commonAnalyticsInputSchema,
  includeDate: z.boolean().optional().default(false),
  channel: z
    .enum(["organic_search", "all"])
    .optional()
    .default("organic_search"),
});
type PagePerformanceArgs = z.infer<typeof pagePerformanceInputSchema>;

export const getGoogleAnalyticsPagePerformanceTool = {
  name: "get_google_analytics_page_performance",
  config: {
    title: "Get Google Analytics page performance",
    description:
      "Get page views, users, engagement duration, and key events for each page. Organic Search is the default channel; set channel to all to include every channel. Reads the project's GA4 property while Google Analytics is its active analytics provider. Uses no credits. For the pages visitors land on from search, with transactions and revenue, use get_analytics_organic_landing_pages.",
    inputSchema: pagePerformanceInputSchema,
    outputSchema: reportOutputSchema,
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: createAnalyticsReportHandler<PagePerformanceArgs>(
    "Page performance",
    (args) => ({
      ...args,
      kind: "page_performance",
    }),
  ),
};

const opportunityInputSchema = z.strictObject({
  projectId: projectIdSchema,
  startDate: dateSchema.optional(),
  endDate: dateSchema.optional(),
  limit: z.number().int().min(1).max(100).optional().default(50),
});
type OpportunityArgs = z.infer<typeof opportunityInputSchema>;

export const getSearchOpportunitiesTool = {
  name: "get_search_opportunities",
  config: {
    title: "Get search opportunities",
    description:
      "Find the pages most worth improving: joins Search Console pages ranking in positions 4–20 with their organic landing-page outcomes from the project's active analytics provider, then scores matched opportunities by demand, business value, and reachability. Business value is the key-event rate where pages had key events, otherwise an engagement measure (engagement rate, or the share of sessions that didn't bounce for a provider with no conversion flag); the result names the metric. Unmatched pages remain visible and unscored. Uses no credits. For the queries behind a page, use get_search_console_performance.",
    inputSchema: opportunityInputSchema,
    outputSchema: opportunityOutputSchema,
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: OpportunityArgs, context) => {
    try {
      const result = await SearchOpportunityService.getOpportunities(args);
      const pages = await savedPageMetadata(
        args.projectId,
        result.rows.map((row) => row.page),
      );
      return mcpResponse({
        text: opportunityText(result) + pageMetadataText(pages),
        meta: buildProjectMeta(context, args.projectId),
        structuredContent: { ...result, ...(pages.length && { pages }) },
      });
    } catch (error) {
      return errorResponse(args, context, error);
    }
  }),
};

const ecommerceInputSchema = z.strictObject({
  ...commonAnalyticsInputSchema,
  breakdown: z.enum(["item", "landing_page"]).optional().default("item"),
  onlyWithTransactions: z.boolean().optional().default(false),
  channel: z
    .enum(["organic_search", "all"])
    .optional()
    .default("organic_search"),
});
type EcommerceArgs = z.infer<typeof ecommerceInputSchema>;

export const getGoogleAnalyticsEcommercePerformanceTool = {
  name: "get_google_analytics_ecommerce_performance",
  config: {
    title: "Get Google Analytics ecommerce performance",
    description:
      "Get ecommerce results from GA4: item views, add-to-cart units, purchases, and item revenue by item, or transactions and purchase revenue by landing page. Returns a detected, none, or unknown activity state; landing pages can be limited to those with transactions. Organic Search is the default channel. Reads the project's GA4 property while Google Analytics is its active analytics provider. Uses no credits.",
    inputSchema: ecommerceInputSchema,
    outputSchema: reportOutputSchema,
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: createAnalyticsReportHandler<EcommerceArgs>(
    "Ecommerce performance",
    (args) => ({
      ...args,
      kind: "ecommerce_performance",
      ecommerceBreakdown: args.breakdown,
      ecommerceOnlyWithTransactions: args.onlyWithTransactions,
      breakdown: undefined,
    }),
  ),
};

const siteSearchInputSchema = z.strictObject(commonAnalyticsInputSchema);
type SiteSearchArgs = z.infer<typeof siteSearchInputSchema>;

export const getGoogleAnalyticsSiteSearchTool = {
  name: "get_google_analytics_site_search",
  config: {
    title: "Get Google Analytics site search",
    description:
      "Get the terms visitors search for on the site itself, with search events, users, sessions, engaged sessions, and engagement rate. Requires GA4 site-search measurement. Reads the project's GA4 property while Google Analytics is its active analytics provider. Uses no credits. For the Google searches that bring visitors to the site, use get_search_console_performance.",
    inputSchema: siteSearchInputSchema,
    outputSchema: reportOutputSchema,
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: createAnalyticsReportHandler<SiteSearchArgs>(
    "Site search",
    (args) => ({
      ...args,
      kind: "site_search",
      channel: "all",
    }),
  ),
};

const audienceInputSchema = z.strictObject({
  ...commonAnalyticsInputSchema,
  breakdown: z
    .enum(["device", "country", "new_vs_returning"])
    .optional()
    .default("device"),
  channel: z
    .enum(["organic_search", "all"])
    .optional()
    .default("organic_search"),
  comparePreviousPeriod: z.boolean().optional().default(false),
});
type AudienceArgs = z.infer<typeof audienceInputSchema>;

export const getGoogleAnalyticsAudienceBreakdownTool = {
  name: "get_google_analytics_audience_breakdown",
  config: {
    title: "Get Google Analytics audience breakdown",
    description:
      "Break down a site's visitors by device, country, or new versus returning, with users, sessions, engagement, and key events. A previous-period comparison is available for the device and new-versus-returning breakdowns. Organic Search is the default channel. There are no demographic or user-level dimensions. Reads the project's GA4 property while Google Analytics is its active analytics provider. Uses no credits.",
    inputSchema: audienceInputSchema,
    outputSchema: reportOutputSchema,
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: createAnalyticsReportHandler<AudienceArgs>(
    "Audience breakdown",
    (args) => ({
      ...args,
      kind: "audience_breakdown",
      audienceBreakdown: args.breakdown,
      breakdown: undefined,
    }),
  ),
};

const measurementHealthInputSchema = z.strictObject({
  projectId: projectIdSchema,
});
type MeasurementHealthArgs = z.infer<typeof measurementHealthInputSchema>;

export const getGoogleAnalyticsMeasurementHealthTool = {
  name: "get_google_analytics_measurement_health",
  config: {
    title: "Get Google Analytics measurement health",
    description:
      "Check how Google Analytics is set up on the connected property: data streams, web measurement IDs, enhanced-measurement settings, key events, and custom definitions. Use it when GA4 numbers look missing or wrong. Reads the project's GA4 property while Google Analytics is its active analytics provider. Uses no credits.",
    inputSchema: measurementHealthInputSchema,
    outputSchema: measurementHealthOutputSchema,
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: MeasurementHealthArgs, context) => {
    try {
      await requireGoogleAnalyticsActive(args.projectId);
      const result = await Ga4MeasurementHealthService.getMeasurementHealth(
        args.projectId,
      );
      return mcpResponse({
        text: measurementHealthText(result),
        meta: buildProjectMeta(context, args.projectId),
        structuredContent: result,
      });
    } catch (error) {
      return errorResponse(args, context, error);
    }
  }),
};
