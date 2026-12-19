import { GscService } from "@/server/features/gsc/services/GscService";
import {
  buildClickChanges,
  sumSearchTotals,
} from "@/server/features/gsc/searchPerformanceReport";
import { RankTrackingRepository } from "@/server/features/rank-tracking/repositories/RankTrackingRepository";
import { getLatestResults } from "@/server/features/rank-tracking/services/rankTrackingResults";
import { AuditRepository } from "@/server/features/audit/repositories/AuditRepository";
import { getIssueTypePageCountsForAudit } from "@/server/features/audit/repositories/auditSummaryQueries";
import { AuditStatus } from "@/shared/audit-status";
import {
  formatGscPlatformLabel,
  GSC_PLATFORM_PREFIX,
  isGscPlatformProperty,
} from "@/shared/gsc";
import type { WeeklyReportWeek } from "./weeklyReportWindow";

const DAY_MS = 24 * 60 * 60 * 1000;
// Each period's top rows by clicks, compared to find what moved, as on the
// Search Performance page.
const COMPARISON_ROW_LIMIT = 1000;
const MOVERS_PER_SIDE = 3;
// A query or page has to gain or lose at least this many clicks to count as
// moving, so a site with a handful of clicks doesn't list 0 → 1 changes.
const MIN_CLICK_CHANGE = 3;
// A tracker or audit older than this isn't "this week" any more.
const RANK_CHECK_MAX_AGE_MS = 8 * DAY_MS;
const AUDIT_MAX_AGE_MS = 30 * DAY_MS;

/** A query or page and its change in clicks, e.g. "+38 clicks", in `gain`
 *  or `drop` with the other empty, so the template can colour each. */
type Mover = { name: string; gain: string; drop: string };

type SlotIndex = 1 | 2 | 3 | 4 | 5 | 6;
type MoverSlots<Prefix extends "query" | "page"> = {
  [K in SlotIndex as `${Prefix}${K}${"Name" | "Gain" | "Drop"}`]: string;
};

/** Flat event properties for the Loops `weekly_report_ready` workflow. Loops
 *  event properties only allow primitives (no arrays), so the up-to-6 query
 *  and page movers sit in numbered slots with unused slots empty (`""`) and
 *  hidden by LMX `<Section if="{event.query2Name}">` blocks. Every metric
 *  delta is an Up/Down pair with one side empty so the template colours Up
 *  green and Down red (for average position a lower number is better, so
 *  8.0 → 7.2 is "+0.8" in Up). */
export type WeeklyReportEventProperties = {
  projectName: string;
  siteName: string;
  dateRange: string;
  clicks: string;
  clicksUp: string;
  clicksDown: string;
  impressions: string;
  impressionsUp: string;
  impressionsDown: string;
  ctr: string;
  ctrUp: string;
  ctrDown: string;
  position: string;
  positionUp: string;
  positionDown: string;
  rankTrackingUp: string;
  rankTrackingDown: string;
  rankTrackingTotal: string;
  siteAuditIssues: string;
  siteAuditDetail: string;
  reportUrl: string;
} & MoverSlots<"query"> &
  MoverSlots<"page">;

type Delta = { up: string; down: string };

type ReportProject = { id: string; name: string };

const integer = new Intl.NumberFormat("en-US");
const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const shortDateWithYear = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/** The report's Loops event properties, or null when Search Console has no
 *  impressions for the week. Throws what GscService throws, a lost grant or
 *  missing connection among them. */
export async function buildWeeklyReport(input: {
  project: ReportProject;
  week: WeeklyReportWeek;
  reportUrl: string;
  now: Date;
}): Promise<WeeklyReportEventProperties | null> {
  const { project, week } = input;
  const gsc = await GscService.getWeeklyPerformance({
    projectId: project.id,
    range: week.range,
    previousRange: week.previousRange,
    comparisonRowLimit: COMPARISON_ROW_LIMIT,
  });
  if (!gsc) return null;

  const totals = sumSearchTotals(gsc.days);
  if (totals.impressions === 0) return null;
  const previous = sumSearchTotals(gsc.previousDays);
  const [rankTracking, siteAudit] = await Promise.all([
    summarizeRankTracking(project.id, input.now),
    summarizeSiteAudit(project.id, input.now),
  ]);
  const clicks = percentDelta(totals.clicks, previous.clicks);
  const impressions = percentDelta(totals.impressions, previous.impressions);
  // With no impressions the week before, last week's CTR is 0%, not a real rate.
  const ctr =
    previous.impressions === 0
      ? metricDelta(0, "New")
      : pointDelta(totals.ctr, previous.ctr);
  const position = positionDelta(totals.position, previous.position);

  return {
    projectName: project.name,
    siteName: siteName(gsc),
    dateRange: formatRange(week.range),
    clicks: integer.format(totals.clicks),
    clicksUp: clicks.up,
    clicksDown: clicks.down,
    impressions: integer.format(totals.impressions),
    impressionsUp: impressions.up,
    impressionsDown: impressions.down,
    ctr: `${(totals.ctr * 100).toFixed(1)}%`,
    ctrUp: ctr.up,
    ctrDown: ctr.down,
    position: totals.position.toFixed(1),
    positionUp: position.up,
    positionDown: position.down,
    ...packQueryMovers(movers(gsc.queries, gsc.previousQueries, (key) => key)),
    ...packPageMovers(movers(gsc.pages, gsc.previousPages, pagePath)),
    rankTrackingUp: rankTracking?.up ?? "",
    rankTrackingDown: rankTracking?.down ?? "",
    rankTrackingTotal: rankTracking?.total ?? "",
    siteAuditIssues: siteAudit?.issues ?? "",
    siteAuditDetail: siteAudit?.detail ?? "",
    reportUrl: input.reportUrl,
  };
}

function slot(items: Mover[], index: number) {
  return items[index] ?? { name: "", gain: "", drop: "" };
}

function packQueryMovers(items: Mover[]): MoverSlots<"query"> {
  const [m1, m2, m3, m4, m5, m6] = [0, 1, 2, 3, 4, 5].map((i) =>
    slot(items, i),
  );
  return {
    query1Name: m1.name,
    query1Gain: m1.gain,
    query1Drop: m1.drop,
    query2Name: m2.name,
    query2Gain: m2.gain,
    query2Drop: m2.drop,
    query3Name: m3.name,
    query3Gain: m3.gain,
    query3Drop: m3.drop,
    query4Name: m4.name,
    query4Gain: m4.gain,
    query4Drop: m4.drop,
    query5Name: m5.name,
    query5Gain: m5.gain,
    query5Drop: m5.drop,
    query6Name: m6.name,
    query6Gain: m6.gain,
    query6Drop: m6.drop,
  };
}

function packPageMovers(items: Mover[]): MoverSlots<"page"> {
  const [m1, m2, m3, m4, m5, m6] = [0, 1, 2, 3, 4, 5].map((i) =>
    slot(items, i),
  );
  return {
    page1Name: m1.name,
    page1Gain: m1.gain,
    page1Drop: m1.drop,
    page2Name: m2.name,
    page2Gain: m2.gain,
    page2Drop: m2.drop,
    page3Name: m3.name,
    page3Gain: m3.gain,
    page3Drop: m3.drop,
    page4Name: m4.name,
    page4Gain: m4.gain,
    page4Drop: m4.drop,
    page5Name: m5.name,
    page5Gain: m5.gain,
    page5Drop: m5.drop,
    page6Name: m6.name,
    page6Gain: m6.gain,
    page6Drop: m6.drop,
  };
}

function movers(
  current: Parameters<typeof buildClickChanges>[0],
  previous: Parameters<typeof buildClickChanges>[1],
  label: (key: string) => string,
): Mover[] {
  const { gained, lost } = buildClickChanges(
    current,
    previous,
    COMPARISON_ROW_LIMIT,
  );
  const biggest = (rows: typeof gained) =>
    rows
      .filter(
        (row) => Math.abs(row.clicks - row.prevClicks) >= MIN_CLICK_CHANGE,
      )
      .slice(0, MOVERS_PER_SIDE);
  const moved = [...biggest(gained), ...biggest(lost)].map((row) => {
    const change = row.clicks - row.prevClicks;
    return {
      name: label(row.key),
      ...toDelta(change, `${sign(change)}${plural(Math.abs(change), "click")}`),
    };
  });
  return moved.length > 0
    ? moved
    : [{ name: "No big changes this week", gain: "", drop: "" }];
}

/** Rankings up and down since last week, of all tracked ("12 up", "4 down",
 *  "46 tracked rankings"). Each keyword counts once per device it is tracked on. Null
 *  when the project has no tracker checked in the last week. */
async function summarizeRankTracking(projectId: string, now: Date) {
  const configs = await RankTrackingRepository.getConfigsForProject(projectId);
  let up = 0;
  let down = 0;
  let tracked = 0;
  for (const config of configs) {
    const { rows, run } = await getLatestResults(config.id, projectId, "7d");
    const checkedAt = run?.lastCheckedAt ? Date.parse(run.lastCheckedAt) : 0;
    if (now.getTime() - checkedAt > RANK_CHECK_MAX_AGE_MS) continue;
    for (const row of rows) {
      for (const result of [row.desktop, row.mobile]) {
        if (result.checkedAt === null) continue;
        tracked++;
        // Not ranking sorts below every position.
        const position = result.position ?? Infinity;
        const previousPosition = result.previousPosition ?? Infinity;
        if (position < previousPosition) up++;
        else if (position > previousPosition) down++;
      }
    }
  }
  if (tracked === 0) return null;
  return {
    up: `${integer.format(up)} up`,
    down: `${integer.format(down)} down`,
    total: `${integer.format(tracked)} tracked rankings`,
  };
}

/** The latest audit's issues ("4 critical · 12 warnings") and when and how
 *  big it was ("Dec 3 · 140 pages crawled"). Null when the project has no audit
 *  finished in the last 30 days. */
async function summarizeSiteAudit(projectId: string, now: Date) {
  const audits = await AuditRepository.getAuditsByProject(projectId);
  const audit = audits.find((row) => row.status === AuditStatus.Completed);
  if (
    !audit?.completedAt ||
    now.getTime() - Date.parse(audit.completedAt) > AUDIT_MAX_AGE_MS
  )
    return null;
  const issues = await getIssueTypePageCountsForAudit(audit.id);
  const countFor = (severity: string) =>
    issues
      .filter((issue) => issue.severity === severity)
      .reduce((total, issue) => total + issue.pages, 0);
  const critical = countFor("critical");
  const warnings = countFor("warning");
  return {
    issues: `${integer.format(critical)} critical · ${plural(warnings, "warning")}`,
    detail: `${shortDate.format(Date.parse(audit.completedAt))} · ${plural(audit.pagesCrawled, "page")} crawled`,
  };
}

function plural(count: number, noun: string) {
  return `${integer.format(count)} ${noun}${count === 1 ? "" : "s"}`;
}

// Zero counts as Up: "No change" shouldn't read as bad news.
function toDelta(change: number, text: string) {
  return change >= 0 ? { gain: text, drop: "" } : { gain: "", drop: text };
}

function metricDelta(change: number, text: string): Delta {
  const { gain, drop } = toDelta(change, text);
  return { up: gain, down: drop };
}

function sign(change: number) {
  return change > 0 ? "+" : change < 0 ? "−" : "";
}

function percentDelta(current: number, previous: number) {
  if (previous === 0) return metricDelta(0, current > 0 ? "New" : "No change");
  const change = Math.round(((current - previous) / previous) * 100);
  if (change === 0) return metricDelta(0, "No change");
  return metricDelta(
    change,
    `${sign(change)}${integer.format(Math.abs(change))}%`,
  );
}

function pointDelta(current: number, previous: number) {
  const change = Math.round((current - previous) * 1000) / 10;
  if (change === 0) return metricDelta(0, "No change");
  return metricDelta(
    change,
    `${sign(change)}${Math.abs(change).toFixed(1)} pts`,
  );
}

// A lower position is better, so the sign is flipped: going from 8.0 to 7.2
// is "+0.8", in Up.
function positionDelta(current: number, previous: number) {
  if (previous === 0) return metricDelta(0, "New");
  const change = Math.round((previous - current) * 10) / 10;
  if (change === 0) return metricDelta(0, "No change");
  return metricDelta(change, `${sign(change)}${Math.abs(change).toFixed(1)}`);
}

function formatRange(range: { startDate: string; endDate: string }) {
  return `${shortDate.format(Date.parse(range.startDate))} – ${shortDateWithYear.format(Date.parse(range.endDate))}`;
}

// "sc-domain:example.com", "https://example.com/", or a platform property.
function siteName(gsc: {
  siteUrl: string;
  platform: string | null;
  platformHandle: string | null;
}) {
  if (isGscPlatformProperty(gsc.siteUrl)) {
    return (
      formatGscPlatformLabel({
        platform: gsc.platform,
        handle: gsc.platformHandle,
      }) ?? gsc.siteUrl.slice(GSC_PLATFORM_PREFIX.length)
    );
  }
  if (gsc.siteUrl.startsWith("sc-domain:"))
    return gsc.siteUrl.slice("sc-domain:".length);
  return URL.canParse(gsc.siteUrl) ? new URL(gsc.siteUrl).host : gsc.siteUrl;
}

function pagePath(page: string) {
  if (!URL.canParse(page)) return page;
  const url = new URL(page);
  return `${url.pathname}${url.search}`;
}
