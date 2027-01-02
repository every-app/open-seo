import { sort } from "remeda";
import {
  comparisonValue,
  previousPeriod,
  resolveReportDateRange,
  shiftDate,
} from "@/server/features/analytics/analyticsDates";
import { mapApiKeyProviderError } from "@/server/features/analytics/apiKeyProviderErrors";
import {
  keyConnectionSource,
  normalizePage,
  pagedReport,
  requireKeyConnection,
  type DateInput,
  type PageInput,
  type ReportRow,
} from "@/server/features/analytics/keyProviderReports";
import {
  AnalyticsErrorCode,
  AnalyticsReportError,
} from "@/server/lib/analyticsErrors";
import { decryptSecret } from "@/server/lib/apiKeyEncryption";
import {
  createSimpleAnalyticsClient,
  FIELD_LIMIT,
  SIMPLE_TOOLS_HOST,
  TOOLS_LIMIT,
} from "@/server/lib/simpleAnalyticsClient";
import { AnalyticsProvider } from "@/shared/analytics";

const provider = AnalyticsProvider.SimpleAnalytics;
// The Stats API accepts one normalized referrer per request.
const engines = ["google", "bing.com", "duckduckgo.com"];
const organic =
  "Search estimates include Google, Bing and DuckDuckGo referrals. Paid clicks may be included and other engines are omitted.";
const metrics = ["visits", "pageviews"];
type Page = PageInput & { projectId: string };
type Counts = { visits: number; pageviews: number };
type Group = { value: string; visitors: number; pageviews: number };

async function context(input: DateInput & { projectId: string }) {
  const connection = await requireKeyConnection(input.projectId, provider);
  if (!connection.encryptedApiKey)
    throw new AnalyticsReportError(
      AnalyticsErrorCode.KeyRejected,
      "Reconnect Simple Analytics in project settings.",
    );
  const dateRange = resolveReportDateRange(input, connection.timeZone);
  const tools = connection.host === SIMPLE_TOOLS_HOST;
  const read = createSimpleAnalyticsClient(
    connection.siteId,
    await decryptSecret(connection.encryptedApiKey),
    connection.timeZone,
    tools,
  );
  return {
    connection,
    dateRange,
    read,
    filters: tools ? [engines] : engines.map((engine) => [engine]),
    limit: tools ? TOOLS_LIMIT : FIELD_LIMIT,
    definition: tools
      ? "Google, Bing and DuckDuckGo referrals without a detected ad click ID. Some paid visits may go unrecognized."
      : organic,
    range: dateRange.resolvedDateRange,
  };
}

function reportError(error: unknown): never {
  mapApiKeyProviderError(
    error,
    provider,
    "Reconnect Simple Analytics in project settings. Approved access may have expired.",
  );
}

function add(target: Counts, row: { visitors: number; pageviews: number }) {
  // Simple Analytics calls visits "visitors" in its Stats API.
  target.visits += row.visitors;
  target.pageviews += row.pageviews;
}

async function getOrganicOverview(
  input: DateInput & { projectId: string; trend?: "daily" | "weekly" },
) {
  const { connection, dateRange, range, read, filters, definition } =
    await context(input);
  const previousDateRange = previousPeriod(range);
  const trend = input.trend ?? "daily";
  const current: Record<string, number> & Counts = { visits: 0, pageviews: 0 };
  const previous: Record<string, number> & Counts = { visits: 0, pageviews: 0 };
  const buckets = new Map<string, Counts>();
  // Read daily counts once per engine for both periods, splitting long
  // ranges so a histogram never has to exceed the API's field limit.
  const combined = {
    startDate: previousDateRange.startDate,
    endDate: range.endDate,
  };
  const periods =
    shiftDate(combined.startDate, FIELD_LIMIT) <= combined.endDate
      ? [previousDateRange, range]
      : [combined];
  const results = await Promise.all(
    periods.flatMap((period) =>
      filters.map((engine) => read("histogram", period, engine)),
    ),
  ).catch(reportError);
  for (const { histogram } of results) {
    for (const row of histogram) {
      if (row.date < range.startDate) {
        add(previous, row);
        continue;
      }
      add(current, row);
      const day = new Date(row.date).getUTCDay();
      const key =
        trend === "weekly" ? shiftDate(row.date, -((day + 6) % 7)) : row.date;
      const bucket = buckets.get(key) ?? { visits: 0, pageviews: 0 };
      add(bucket, row);
      buckets.set(key, bucket);
    }
  }
  const series: ReportRow[] = sort([...buckets.keys()], (a, b) =>
    a.localeCompare(b),
  ).map((key) => ({
    [trend === "weekly" ? "weekStart" : "date"]: key,
    ...buckets.get(key),
  }));
  return {
    status: "ok" as const,
    source: keyConnectionSource(connection, provider),
    request: {
      requestedDateRange: dateRange.requestedDateRange,
      resolvedDateRange: range,
      previousDateRange,
      timeZone: connection.timeZone,
      channel: "organic_search" as const,
      trend,
    },
    definition,
    current,
    previous,
    comparison: Object.fromEntries(
      metrics.map((metric) => [
        metric,
        comparisonValue(current[metric], previous[metric]),
      ]),
    ),
    trend: series,
    warnings: dateRange.warnings,
  };
}

function grouped(
  input: Page,
  ctx: Awaited<ReturnType<typeof context>>,
  data: {
    reportKind: string;
    channel: "organic_search" | "all";
    breakdown: string | null;
    dimensions: string[];
    metrics: string[];
    definition: string;
    rows: ReportRow[];
    limited: boolean;
  },
) {
  const page = normalizePage(input);
  const report = pagedReport({
    connection: ctx.connection,
    provider,
    dateRange: ctx.dateRange,
    page,
    reportKind: data.reportKind,
    channel: data.channel,
    breakdown: data.breakdown,
    dimensions: data.dimensions,
    metrics: data.metrics,
    definition:
      data.definition +
      (data.limited
        ? " Results may be incomplete because a Simple Analytics breakdown reached its entry limit."
        : ""),
    rows: data.rows.slice(page.offset, page.offset + page.limit),
    totalRowCount: data.rows.length,
  });
  if (data.limited) report.warnings.push("row_cap_reached");
  return report;
}

function merge(
  groups: Group[][],
  dimension: string,
  identify: (value: string) => string,
) {
  const totals = new Map<string, Counts>();
  for (const row of groups.flat()) {
    const key = identify(row.value);
    const counts = totals.get(key) ?? { visits: 0, pageviews: 0 };
    add(counts, row);
    totals.set(key, counts);
  }
  return sort(
    [...totals],
    ([a, x], [b, y]) => y.visits - x.visits || a.localeCompare(b),
  ).map(([key, counts]) => ({ [dimension]: key, ...counts }));
}

async function getOrganicLandingPages(input: Page) {
  const ctx = await context(input);
  const results = await Promise.all(
    ctx.filters.map((engine) => ctx.read("pages", ctx.range, engine)),
  ).catch(reportError);
  const pages = merge(
    results.map((r) => r.pages),
    "landingPage",
    (path) => path,
  );
  return grouped(input, ctx, {
    reportKind: "landing_pages",
    channel: "organic_search",
    breakdown: null,
    dimensions: ["hostName", "landingPage"],
    metrics,
    definition:
      ctx.definition +
      " Pages with an external search referrer approximate landing pages.",
    rows: pages.map((row) => ({ hostName: ctx.connection.siteId, ...row })),
    limited: results.some((r) => r.pages.length === ctx.limit),
  });
}

async function getTrafficAcquisition(
  input: Page & { breakdown?: "channel_group" | "source_medium" | "campaign" },
) {
  const breakdown = input.breakdown ?? "channel_group";
  if (breakdown === "source_medium")
    throw new AnalyticsReportError(
      AnalyticsErrorCode.OptionUnsupported,
      "Simple Analytics cannot pair sources with media. Use channel_group or campaign.",
    );
  const ctx = await context(input);
  const campaign = breakdown === "campaign";
  const groups = campaign
    ? (await ctx.read("utm_campaigns", ctx.range).catch(reportError))
        .utm_campaigns
    : (await ctx.read("referrers", ctx.range).catch(reportError)).referrers;
  const dimension = campaign ? "utmCampaign" : "channel";
  const rows = merge([groups], dimension, (value) =>
    campaign
      ? value
      : engines.includes(value)
        ? "Search referrals"
        : "Other referrals",
  );
  return grouped(input, ctx, {
    reportKind: "traffic_acquisition",
    channel: "all",
    breakdown,
    dimensions: [dimension],
    metrics,
    definition: campaign
      ? "Tagged UTM campaigns only."
      : organic +
        " Only recorded referrers are grouped. Direct traffic is excluded.",
    rows,
    limited: groups.length === ctx.limit,
  });
}

async function getConversions(
  input: Page & {
    breakdown?: "event" | "event_and_landing_page";
    channel?: "organic_search" | "all";
  },
) {
  if (input.breakdown === "event_and_landing_page")
    throw new AnalyticsReportError(
      AnalyticsErrorCode.OptionUnsupported,
      "Simple Analytics cannot split events by landing page. Use event.",
    );
  const ctx = await context(input);
  const channel = input.channel ?? "organic_search";
  const results = await Promise.all(
    (channel === "all" ? [undefined] : ctx.filters).map((engine) =>
      ctx.read("events", ctx.range, engine),
    ),
  ).catch(reportError);
  const totals = new Map<string, number>();
  for (const { events } of results)
    for (const { name, total } of events)
      totals.set(name, (totals.get(name) ?? 0) + total);
  const rows = sort(
    [...totals],
    ([a, x], [b, y]) => y - x || a.localeCompare(b),
  ).map(([event, events]) => ({ event, events }));
  return grouped(input, ctx, {
    reportKind: "conversions",
    channel,
    breakdown: "event",
    dimensions: ["event"],
    metrics: ["events"],
    definition:
      "Counts recorded events, which may include non-conversions." +
      (channel === "organic_search" ? " " + ctx.definition : ""),
    rows,
    limited: results.some((r) => r.events.length === ctx.limit),
  });
}

export const SimpleAnalyticsReportingService = {
  getOrganicOverview,
  getOrganicLandingPages,
  getTrafficAcquisition,
  getConversions,
};
export type SimpleAnalyticsOverviewResult = Awaited<
  ReturnType<typeof getOrganicOverview>
>;
