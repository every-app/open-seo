import { sort } from "remeda";
import { GSC_DATA_LAG_DAYS } from "@/server/features/gsc/searchAnalytics";
import { previousPeriod } from "@/server/features/gsc/searchPerformanceReport";
import type { GscSearchAnalyticsRow } from "@/server/lib/gscClient";
import { WrappedPeriodMode, WrappedWin } from "@/shared/seo-wrapped";

const DAY_MS = 24 * 60 * 60 * 1000;
// Search Console growth counts when the period beats the one before it by at
// least 10% and by a real amount, so 3 clicks becoming 4 is not a "win".
const WRAPPED_MIN_GROWTH_RATIO = 0.1;
const WRAPPED_MIN_CLICK_GAIN = 10;
const WRAPPED_MIN_IMPRESSION_GAIN = 100;
// Less than four weeks since install is too little to compare.
const MIN_SINCE_INSTALL_DAYS = 28;
// Two windows (the period and the one before it) must fit inside Search
// Console's 16 months of history.
const MAX_PERIOD_DAYS = 240;
const CLIMBER_LIMIT = 5;

export type WrappedPeriod = {
  mode: WrappedPeriodMode;
  installedOn: string;
  startDate: string;
  endDate: string;
  baselineStartDate: string;
  baselineEndDate: string;
  days: number;
};

function utcDay(date: string): number {
  return Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
}

function formatUtcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** The period the deck covers, ending at the last day Search Console has
 *  data for, and the same-length period before it. `installedAt` is the
 *  project's creation timestamp in either dialect's format. */
export function resolveWrappedPeriod(
  installedAt: string,
  today: Date = new Date(),
): WrappedPeriod {
  const end = utcDay(today.toISOString()) - GSC_DATA_LAG_DAYS * DAY_MS;
  const installed = utcDay(installedAt);
  const daysSinceInstall = Math.floor((end - installed) / DAY_MS) + 1;
  const mode =
    daysSinceInstall < MIN_SINCE_INSTALL_DAYS
      ? WrappedPeriodMode.New
      : daysSinceInstall <= MAX_PERIOD_DAYS
        ? WrappedPeriodMode.SinceInstall
        : WrappedPeriodMode.Recent;
  const days =
    mode === WrappedPeriodMode.SinceInstall
      ? daysSinceInstall
      : MAX_PERIOD_DAYS;
  const startDate = formatUtcDay(end - (days - 1) * DAY_MS);
  const endDate = formatUtcDay(end);
  const baseline = previousPeriod(startDate, endDate);
  return {
    mode,
    installedOn: formatUtcDay(installed),
    startDate,
    endDate,
    baselineStartDate: baseline.startDate,
    baselineEndDate: baseline.endDate,
    days,
  };
}

export type WrappedSearchTotals = {
  clicks: number;
  impressions: number;
  /** Impression-weighted; null without impressions. */
  position: number | null;
  prevClicks: number;
  prevImpressions: number;
  prevPosition: number | null;
  /** Per 7-day block of the period (and of the baseline), oldest first. The
   *  last block may be shorter. */
  weeklyClicks: number[];
  prevWeeklyClicks: number[];
  weeklyImpressions: number[];
};

/** Sum `pick` over 7-day blocks of the `days` starting at `startDate`, from
 *  `["date"]` rows; rows outside the window are ignored. */
export function weeklyTotals(
  rows: GscSearchAnalyticsRow[],
  window: { startDate: string; days: number },
  pick: (row: GscSearchAnalyticsRow) => number,
): number[] {
  const start = utcDay(window.startDate);
  const weeks = Array.from({ length: Math.ceil(window.days / 7) }, () => 0);
  for (const row of rows) {
    const date = row.keys?.[0];
    if (!date) continue;
    const week = Math.floor((utcDay(date) - start) / (7 * DAY_MS));
    if (week >= 0 && week < weeks.length) weeks[week] += pick(row);
  }
  return weeks;
}

/** Split one `["date"]` query spanning baseline + period into both totals.
 *  Null when neither period has an impression: a property with no data yet
 *  has nothing to show. */
export function summarizeSearch(
  rows: GscSearchAnalyticsRow[],
  period: WrappedPeriod,
): WrappedSearchTotals | null {
  const start = utcDay(period.startDate);
  const current = { clicks: 0, impressions: 0, weighted: 0, positioned: 0 };
  const previous = { clicks: 0, impressions: 0, weighted: 0, positioned: 0 };
  for (const row of rows) {
    const date = row.keys?.[0];
    if (!date) continue;
    const bucket = utcDay(date) >= start ? current : previous;
    bucket.clicks += row.clicks;
    bucket.impressions += row.impressions;
    if (typeof row.position === "number") {
      bucket.weighted += row.position * row.impressions;
      bucket.positioned += row.impressions;
    }
  }
  if (current.impressions === 0 && previous.impressions === 0) return null;
  const now = { startDate: period.startDate, days: period.days };
  const before = { startDate: period.baselineStartDate, days: period.days };
  return {
    clicks: current.clicks,
    impressions: current.impressions,
    position: averagePosition(current),
    prevClicks: previous.clicks,
    prevImpressions: previous.impressions,
    prevPosition: averagePosition(previous),
    weeklyClicks: weeklyTotals(rows, now, (row) => row.clicks),
    prevWeeklyClicks: weeklyTotals(rows, before, (row) => row.clicks),
    weeklyImpressions: weeklyTotals(rows, now, (row) => row.impressions),
  };
}

function averagePosition(bucket: { positioned: number; weighted: number }) {
  return bucket.positioned > 0 ? bucket.weighted / bucket.positioned : null;
}

type RankSnapshot = {
  trackingKeywordId: string;
  keyword: string;
  device: "desktop" | "mobile";
  position: number | null;
  checkedAt: string;
};

export type WrappedClimber = {
  keyword: string;
  /** Null = not in the tracked results at the first check. */
  from: number | null;
  to: number;
};

export type WrappedRankings = {
  /** Keywords checked at least twice in the period. */
  compared: number;
  top10Before: number;
  top10Now: number;
  improved: number;
  declined: number;
  climbers: WrappedClimber[];
};

// A keyword's first and latest check on one device; desktop when both were
// checked, so a keyword tracked on two devices counts once.
function pickDevice(snapshots: RankSnapshot[]): Map<string, RankSnapshot> {
  const byKeyword = new Map<string, RankSnapshot>();
  for (const snapshot of snapshots) {
    const existing = byKeyword.get(snapshot.trackingKeywordId);
    if (!existing || snapshot.device === "desktop") {
      byKeyword.set(snapshot.trackingKeywordId, snapshot);
    }
  }
  return byKeyword;
}

function rankValue(position: number | null): number {
  return position ?? Number.POSITIVE_INFINITY;
}

function inTop10(position: number | null): boolean {
  return position !== null && position <= 10;
}

/** Movement between each tracked keyword's first check in the period and its
 *  latest. Null when no keyword has been checked twice. */
export function summarizeRankings(
  earliest: RankSnapshot[],
  latest: RankSnapshot[],
): WrappedRankings | null {
  const first = pickDevice(earliest);
  const last = pickDevice(latest);
  const pairs: Array<{
    keyword: string;
    from: number | null;
    to: number | null;
  }> = [];
  for (const [id, start] of first) {
    const end = last.get(id);
    if (!end || end.device !== start.device || end.checkedAt <= start.checkedAt)
      continue;
    pairs.push({
      keyword: end.keyword,
      from: start.position,
      to: end.position,
    });
  }
  if (pairs.length === 0) return null;

  const climbers = sort(
    pairs.filter(
      (pair): pair is WrappedClimber =>
        pair.to !== null && rankValue(pair.to) < rankValue(pair.from),
    ),
    // A keyword that was not ranking counts as one place past the results.
    (a, b) => (b.from ?? 101) - b.to - ((a.from ?? 101) - a.to) || a.to - b.to,
  );
  return {
    compared: pairs.length,
    top10Before: pairs.filter((pair) => inTop10(pair.from)).length,
    top10Now: pairs.filter((pair) => inTop10(pair.to)).length,
    improved: pairs.filter((pair) => rankValue(pair.to) < rankValue(pair.from))
      .length,
    declined: pairs.filter((pair) => rankValue(pair.to) > rankValue(pair.from))
      .length,
    climbers: climbers.slice(0, CLIMBER_LIMIT),
  };
}

function grew(current: number, previous: number, minGain: number): boolean {
  return (
    current - previous >= minGain &&
    current - previous >= previous * WRAPPED_MIN_GROWTH_RATIO
  );
}

/** The wins that make a deck worth a popup. Any one is enough. */
export function findWins(
  search: WrappedSearchTotals | null,
  rankings: WrappedRankings | null,
): WrappedWin[] {
  const wins: WrappedWin[] = [];
  if (search && grew(search.clicks, search.prevClicks, WRAPPED_MIN_CLICK_GAIN))
    wins.push(WrappedWin.Clicks);
  if (
    search &&
    grew(
      search.impressions,
      search.prevImpressions,
      WRAPPED_MIN_IMPRESSION_GAIN,
    )
  )
    wins.push(WrappedWin.Impressions);
  if (rankings && rankings.top10Now > rankings.top10Before)
    wins.push(WrappedWin.Top10);
  if (rankings && rankings.improved > rankings.declined)
    wins.push(WrappedWin.Climbers);
  return wins;
}

type TrackerRun = { checkedAt: string; top10: number };

/** Tracked keywords in the top 10 at the end of each week of the period,
 *  summed over the project's trackers. A tracker counts its latest check up
 *  to that week; null for weeks before any tracker's first check. `trackers`
 *  holds each tracker's runs, oldest first. */
export function weeklyTop10(
  trackers: TrackerRun[][],
  period: WrappedPeriod,
): Array<number | null> {
  const start = utcDay(period.startDate);
  return Array.from({ length: Math.ceil(period.days / 7) }, (_, week) => {
    const weekEnd = start + (week + 1) * 7 * DAY_MS;
    let total: number | null = null;
    for (const runs of trackers) {
      let latest: TrackerRun | null = null;
      for (const run of runs) if (utcDay(run.checkedAt) < weekEnd) latest = run;
      if (latest) total = (total ?? 0) + latest.top10;
    }
    return total;
  });
}
