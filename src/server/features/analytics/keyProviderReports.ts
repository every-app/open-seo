import type { resolveReportDateRange } from "@/server/features/analytics/analyticsDates";
import {
  AnalyticsKeyConnectionRepository,
  type AnalyticsKeyConnection,
} from "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository";
import {
  AnalyticsErrorCode,
  AnalyticsReportError,
} from "@/server/lib/analyticsErrors";
import {
  ANALYTICS_PROVIDER_LABELS,
  type ApiKeyAnalyticsProvider,
} from "@/shared/analytics";

// What the API-key providers' reports share: the saved connection, paging
// limits, number parsing and the result envelope the MCP text renders.

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 1_000;
/** The deepest row a report pages to. */
export const MAX_ROWS = 10_000;
export const MAX_TREND_ROWS = 1_000;
// Time zones are spliced into provider queries, so only IANA-shaped names pass.
const TIME_ZONE_PATTERN = /^[A-Za-z0-9_+\-/]+$/;

export type DateInput = { startDate?: string; endDate?: string };
export type PageInput = DateInput & { limit?: number; offset?: number };
export type ReportRow = Record<string, string | number | null>;

export async function requireKeyConnection(
  projectId: string,
  provider: ApiKeyAnalyticsProvider,
): Promise<AnalyticsKeyConnection> {
  const { name } = ANALYTICS_PROVIDER_LABELS[provider];
  const connection = await AnalyticsKeyConnectionRepository.getByProjectId(
    projectId,
    provider,
  );
  if (!connection) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.NotConnected,
      `${name} is not connected for this project.`,
    );
  }
  if (!TIME_ZONE_PATTERN.test(connection.timeZone)) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.MalformedResponse,
      `${name} reported a time zone OpenSEO can't use.`,
    );
  }
  return connection;
}

export function numberOrNull(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function normalizePage(input: PageInput) {
  const limit = input.limit ?? DEFAULT_LIMIT;
  const offset = input.offset ?? 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.ValidationError,
      `limit must be an integer from 1 to ${MAX_LIMIT}.`,
    );
  }
  if (!Number.isInteger(offset) || offset < 0 || offset >= MAX_ROWS) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.ValidationError,
      `offset must be an integer from 0 to ${MAX_ROWS - 1}.`,
    );
  }
  // The last page before the cap is shorter than the limit asked for.
  return { limit: Math.min(limit, MAX_ROWS - offset), offset };
}

export function keyConnectionSource<P extends ApiKeyAnalyticsProvider>(
  connection: AnalyticsKeyConnection,
  provider: P,
) {
  return {
    provider,
    host: connection.host,
    id: connection.siteId,
    name: connection.siteName,
  };
}

/** One page of a grouped report, in the shape every API-key provider returns. */
export function pagedReport<P extends ApiKeyAnalyticsProvider>(input: {
  connection: AnalyticsKeyConnection;
  provider: P;
  dateRange: ReturnType<typeof resolveReportDateRange>;
  page: { limit: number; offset: number };
  reportKind: string;
  channel: "organic_search" | "all";
  breakdown: string | null;
  dimensions: readonly string[];
  metrics: readonly string[];
  definition: string | null;
  /** The rows of this page. */
  rows: ReportRow[];
  /** The groups the report found, counted to at least one past MAX_ROWS
   *  when there are more. */
  totalRowCount: number;
}) {
  const { limit, offset } = input.page;
  // Paging stops at MAX_ROWS; the warning says rows exist past it.
  const totalRowCount = Math.min(input.totalRowCount, MAX_ROWS);
  const hasMore =
    input.rows.length > 0 && offset + input.rows.length < totalRowCount;
  return {
    status: "ok" as const,
    source: keyConnectionSource(input.connection, input.provider),
    request: {
      reportKind: input.reportKind,
      requestedDateRange: input.dateRange.requestedDateRange,
      resolvedDateRange: input.dateRange.resolvedDateRange,
      timeZone: input.connection.timeZone,
      channel: input.channel,
      breakdown: input.breakdown,
      dimensions: [...input.dimensions],
      metrics: [...input.metrics],
      limit,
      offset,
    },
    definition: input.definition,
    rowCount: input.rows.length,
    totalRowCount,
    rows: input.rows,
    pageInfo: {
      offset,
      limit,
      hasMore,
      nextOffset: hasMore ? offset + input.rows.length : null,
    },
    warnings: [
      ...input.dateRange.warnings,
      ...(input.totalRowCount > MAX_ROWS ? ["row_cap_reached"] : []),
    ],
  };
}
