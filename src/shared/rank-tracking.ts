import {
  autumnSeoDataCreditsToUsd,
  AUTUMN_MAX_ANNUAL_PLAN_ID,
  AUTUMN_MAX_PLAN_ID,
  AUTUMN_PRO_ANNUAL_PLAN_ID,
  AUTUMN_PRO_PLAN_ID,
  creditsForProviderUsd,
} from "./billing";
import type {
  RankCheckScheduleTime,
  RankTrackingConfig,
} from "@/types/schemas/rank-tracking";

// ---------------------------------------------------------------------------
// Cost constants
// ---------------------------------------------------------------------------

/** DataForSEO task queue (standard priority): cost of first page (10 results) */
const QUEUED_BASE_PAGE_COST_USD = 0.0006;

/** DataForSEO task queue (standard priority): cost of each additional page (75% of base) */
const QUEUED_EXTRA_PAGE_COST_USD = 0.00045;

/**
 * Reads a keyword/device can get in one check: the first, and a second when
 * the first got no page back or missed a keyword that ranked before.
 */
export const MAX_READS_PER_CHECK = 2;

/** First reads still queued when retries can start. Below 50 tasks this rounds to zero. */
export const STRAGGLER_SHARE = 0.02;

/** How long a check takes, shown before and during one. */
export const RANK_CHECK_DURATION_COPY =
  "Usually takes about an hour, up to 2 hours.";

/** Prefix for confirmed provider failures, followed by check counts on partial runs. */
export const RANK_CHECK_PROVIDER_ERROR =
  "Our search data provider couldn't return all requested results.";

/** The queue deadline elapsed without a result. */
export const RANK_CHECK_DELAYED_ERROR =
  "Our search data provider didn't return results in time.";

/** A failed run's error when DataForSEO has no Google results for the tracker's location. */
export function rankCheckUnsupportedLocationError(locationCode: number) {
  return `${UNSUPPORTED_LOCATION_ERROR_START} this tracker's country (location code ${locationCode}). Edit the tracker and choose another country.`;
}
const UNSUPPORTED_LOCATION_ERROR_START = "Google rankings aren't available for";

export function isUnsupportedLocationRunError(
  errorMessage: string | null,
): boolean {
  return errorMessage?.startsWith(UNSUPPORTED_LOCATION_ERROR_START) ?? false;
}

// A check's first results normally arrive within 10 minutes. With none after
// the hour the running banner promises, it is waiting on DataForSEO's queue.
const RANK_CHECK_DELAYED_AFTER_MS = 60 * 60_000;

export function isRankCheckDelayed(run: {
  status: string;
  keywordsChecked: number;
  startedAt: string;
}): boolean {
  return (
    run.status === "running" &&
    run.keywordsChecked === 0 &&
    Date.now() - new Date(run.startedAt).getTime() > RANK_CHECK_DELAYED_AFTER_MS
  );
}

/**
 * Keywords one tracker holds on the base plan, the free plan, and any plan
 * not named in KEYWORDS_PER_CONFIG_BY_PLAN.
 */
export const BASE_KEYWORDS_PER_CONFIG = 1000;

/** Keywords one tracker holds on the Pro plan. */
const PRO_KEYWORDS_PER_CONFIG = 2500;

/**
 * The most keywords any plan lets one tracker hold: the Max plan's limit,
 * and the limit of a deployment without billing. The check pipeline is sized
 * for this on both devices (see TASK_GET_BATCH_MS in rankCheckPaths.ts and
 * MAX_TASK_UNITS_IN_FLIGHT in scheduledRankChecks.ts), so raise them together.
 */
export const MAX_KEYWORDS_PER_CONFIG = 5000;

const KEYWORDS_PER_CONFIG_BY_PLAN: Record<string, number> = {
  [AUTUMN_PRO_PLAN_ID]: PRO_KEYWORDS_PER_CONFIG,
  [AUTUMN_PRO_ANNUAL_PLAN_ID]: PRO_KEYWORDS_PER_CONFIG,
  [AUTUMN_MAX_PLAN_ID]: MAX_KEYWORDS_PER_CONFIG,
  [AUTUMN_MAX_ANNUAL_PLAN_ID]: MAX_KEYWORDS_PER_CONFIG,
};

/** How many keywords one tracker holds on the given paid plan, or on none. */
export function keywordsPerConfigForPlan(paidPlanId: string | null): number {
  return (
    (paidPlanId && KEYWORDS_PER_CONFIG_BY_PLAN[paidPlanId]) ||
    BASE_KEYWORDS_PER_CONFIG
  );
}

function count(keywords: number) {
  return keywords.toLocaleString("en-US");
}

/**
 * What to tell someone whose tracker is full. Below the highest limit it
 * names the plans that allow more.
 */
export function keywordLimitMessage(limit: number): string {
  const reached = `This tracker is at its limit of ${count(limit)} keywords.`;
  const max = `the Max plan ${count(MAX_KEYWORDS_PER_CONFIG)}`;
  if (limit < PRO_KEYWORDS_PER_CONFIG) {
    return `${reached} The Pro plan allows ${count(PRO_KEYWORDS_PER_CONFIG)} per tracker and ${max}.`;
  }
  if (limit < MAX_KEYWORDS_PER_CONFIG) {
    return `${reached} The Max plan allows ${count(MAX_KEYWORDS_PER_CONFIG)} per tracker.`;
  }
  return reached;
}

/** Maximum length of a single tracked keyword */
export const MAX_TRACKED_KEYWORD_LENGTH = 200;

/** Maximum configs (domain+location combos) per project */
export const MAX_CONFIGS_PER_PROJECT = 500;

/** Maximum queued rank-check tasks DataForSEO accepts in one task_post. */
export const MAX_TASKS_PER_POST = 100;

/** DataForSEO bills each request to unwrap up to 100 Google redirects. */
export const MAX_GOTO_URLS_PER_REQUEST = 100;
export const GOTO_URL_CONVERTER_USD = 0.001;

/** A single credit is a tenth of a cent. Never round a quoted ceiling down. */
export function formatRankCheckCost(usd: number) {
  return `$${usd.toFixed(3).replace(/0$/, "")}`;
}

export const rankCheckCostApprovalError = (
  costCredits: number,
  maxCostCredits: number,
) => {
  return `This check now costs up to ${costCredits} credits, above the approved maximum of ${maxCostCredits}. Review the updated estimate before starting a check.`;
};

// ---------------------------------------------------------------------------
// Cost estimation
// ---------------------------------------------------------------------------

/**
 * DataForSEO cost for one standard-queue organic SERP read at the given depth,
 * plus the first-page price resolve_poisoned_results adds to every task.
 */
export function costPerSerpRead(depth: number): number {
  const pages = depth / 10;
  return (
    2 * QUEUED_BASE_PAGE_COST_USD + (pages - 1) * QUEUED_EXTRA_PAGE_COST_USD
  );
}

export const MAX_ORGANIC_DEPTH = 100;
export const DEFAULT_TRACKER_DEPTH = 30;

// Snapshots don't record depth. Since the three-page restriction, a miss
// can't tell us whether the check reached a previous rank beyond page three.
const ORGANIC_LIMIT_START_DATE = "2026-12-16";
const ORGANIC_COMPARISON_DEPTH = 30;

export function comparablePreviousPosition(
  current: { position: number | null; checkedAt: string },
  previous: number | null,
) {
  return current.position === null &&
    current.checkedAt >= ORGANIC_LIMIT_START_DATE &&
    previous !== null &&
    previous > ORGANIC_COMPARISON_DEPTH
    ? null
    : previous;
}

export function pagesToDepth(pages: number): number {
  return pages * 10;
}

// Google Organic bills 5x when the keyword contains an advanced search
// operator (docs.dataforseo.com/v3/serp/google/organic/live/advanced). The
// docs say "contains", so match anywhere: a false match only over-holds.
const SERP_OPERATOR_KEYWORD =
  /(allinanchor|allintext|allintitle|allinurl|cache|define|definition|filetype|id|inanchor|info|intext|intitle|inurl|link|site):/i;

export function serpKeywordCostMultiplier(keyword: string) {
  return SERP_OPERATOR_KEYWORD.test(keyword) ? 5 : 1;
}

export function estimateRankCheckCredits(
  keywords: readonly string[],
  devices: RankTrackingConfig["devices"],
  depth: number,
) {
  const price = costPerSerpRead(depth);
  return rankCheckEstimate(
    keywords.map((keyword) => price * serpKeywordCostMultiplier(keyword)),
    devices,
  );
}

/** Both providers post a batch per 100 pairs and round each bill separately. */
export function rankCheckEstimate(
  keywordUsd: readonly number[],
  devices: RankTrackingConfig["devices"],
) {
  // Match the workflow's keyword-major order for the first read.
  const tasks =
    devices === "both" ? keywordUsd.flatMap((usd) => [usd, usd]) : keywordUsd;
  let firstRead = 0;
  let totalUsd = 0;
  for (let offset = 0; offset < tasks.length; offset += MAX_TASKS_PER_POST) {
    const batchUsd = tasks
      .slice(offset, offset + MAX_TASKS_PER_POST)
      .reduce((sum, usd) => sum + usd, 0);
    firstRead += creditsForProviderUsd(batchUsd);
    totalUsd += batchUsd;
  }

  // Each extra post can add one credit of rounding. Late first results can
  // start a second retry batch, and a hit can trigger a retry on the other device.
  const posts = Math.ceil(tasks.length / MAX_TASKS_PER_POST);
  const extraPosts =
    Number(tasks.length * STRAGGLER_SHARE >= 1) + Number(devices === "both");
  const retryPosts = Math.min(tasks.length, posts + extraPosts);
  const retryCredits =
    creditsForProviderUsd(totalUsd) + Math.max(0, retryPosts - 1);

  // The workflow unwraps saved ranking URLs once after all reads.
  const conversions = Math.ceil(tasks.length / MAX_GOTO_URLS_PER_REQUEST);
  const costCredits =
    firstRead +
    (MAX_READS_PER_CHECK - 1) * retryCredits +
    conversions * creditsForProviderUsd(GOTO_URL_CONVERTER_USD);
  return { costCredits, costUsd: autumnSeoDataCreditsToUsd(costCredits) };
}

// ---------------------------------------------------------------------------
// Schedule
// ---------------------------------------------------------------------------

type ScheduledRankTrackingInterval = Exclude<
  RankTrackingConfig["scheduleInterval"],
  "manual"
>;

// Values written to rank_tracking_configs.last_skip_reason (free-form text in
// the schema; this union keeps writers and UI comparisons in sync).
export type RankTrackingSkipReason =
  | "plan_required"
  | "no_keywords"
  | "insufficient_credits";

// The scheduler ticks every five minutes, and set_rank_tracker_schedule tells
// users a check starts within about 15 minutes of its time, so a check only
// counts as queued once that window has passed.
const SCHEDULED_CHECK_GRACE_MS = 15 * 60_000;

/** What a queued scheduled check does next, wherever one is shown. */
export const QUEUED_CHECK_COPY =
  "It will start on its own when we have capacity.";

/**
 * Whether a tracker's scheduled check is past its time and hasn't started,
 * because scheduled checks are running behind. A skip reason explains a check
 * that didn't run on its own, and a running check isn't waiting.
 */
export function isScheduledCheckQueued(
  tracker: Pick<
    RankTrackingConfig,
    "isActive" | "scheduleInterval" | "nextCheckAt" | "lastSkipReason"
  >,
  checkRunning: boolean,
  now: number,
): boolean {
  if (!tracker.isActive || tracker.scheduleInterval === "manual") return false;
  if (!tracker.nextCheckAt || tracker.lastSkipReason || checkRunning) {
    return false;
  }
  return Date.parse(tracker.nextCheckAt) + SCHEDULED_CHECK_GRACE_MS < now;
}

export function estimateScheduledRankCheckCredits(
  { costUsd, costCredits }: ReturnType<typeof estimateRankCheckCredits>,
  scheduleInterval: ScheduledRankTrackingInterval,
) {
  const checksPerMonth = scheduledChecksPerMonth(scheduleInterval);
  return {
    scheduleInterval,
    costUsd,
    costCredits,
    checksPerMonth,
    monthlyCostUsd: autumnSeoDataCreditsToUsd(costCredits * checksPerMonth),
    monthlyCostCredits: costCredits * checksPerMonth,
  };
}

/** Planning figure for monthly cost estimates, not a calendar count. */
export function scheduledChecksPerMonth(
  scheduleInterval: ScheduledRankTrackingInterval,
) {
  return scheduleInterval === "daily"
    ? 30
    : scheduleInterval === "weekly"
      ? 4
      : 1;
}

export function isScheduledRankTrackingInterval(
  interval: RankTrackingConfig["scheduleInterval"],
): interval is ScheduledRankTrackingInterval {
  return interval !== "manual";
}

/**
 * Monthly checks run on the last day of the month where the user is. That day
 * can fall on a neighbouring UTC date, so the anchor sits `dayShift` days from
 * the UTC month end: -1, 0, or +1.
 */
function monthEndWithTime(
  year: number,
  month: number,
  dayShift: number,
  time: { hour: number; minute: number },
): Date {
  // Day 0 of the following month is the last day of this one.
  return new Date(Date.UTC(year, month + 1, dayShift, time.hour, time.minute));
}

/**
 * Read the day shift back off a stored monthly anchor, so advancing it keeps
 * the same relation to the month end without a column for it. Months have at
 * least 28 days, so the 1st, the last day, and the day before never collide.
 */
function monthlyAnchorDayShift(anchor: Date): number {
  if (anchor.getUTCDate() === 1) return 1;
  const lastDay = new Date(
    Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return anchor.getUTCDate() === lastDay - 1 ? -1 : 0;
}

type UtcScheduleTime = {
  weekday?: number;
  hour: number;
  minute: number;
  /** Days the chosen date moved when converting to UTC: -1, 0, or +1. */
  dayShift: number;
};

/**
 * Shift a chosen time from its timezone to UTC, weekday included. Uses the
 * zone's offset right now: the anchor is fixed in UTC afterwards anyway, so a
 * pick made just before a clock change is an hour off from its first run on.
 */
function scheduleTimeInUtc(
  scheduleTime: RankCheckScheduleTime,
  now: number,
): UtcScheduleTime {
  if (!scheduleTime.timeZone) return { ...scheduleTime, dayShift: 0 };

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: scheduleTime.timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);
  const wallClockAsUtc = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
  );
  // The wall clock above has no seconds, so drop them from `now` too.
  const offsetMinutes = (wallClockAsUtc - now + (now % 60_000)) / 60_000;

  const utcMinutes =
    scheduleTime.hour * 60 + scheduleTime.minute - offsetMinutes;
  const dayShift = Math.floor(utcMinutes / 1440);
  const minutesOfDay = utcMinutes - dayShift * 1440;
  return {
    weekday:
      scheduleTime.weekday === undefined
        ? undefined
        : (scheduleTime.weekday + dayShift + 7) % 7,
    hour: Math.floor(minutesOfDay / 60),
    minute: minutesOfDay % 60,
    dayShift,
  };
}

/**
 * Compute the next check time for a scheduled config.
 *
 * If `previousNextCheckAt` is provided, advances from that anchor by the
 * interval until the result is in the future. This prevents schedule drift
 * when runs are delayed (e.g., a weekly config due Monday that fires on
 * Wednesday will still schedule the next check for the following Monday).
 *
 * Otherwise the first check lands on `chosenTime` when the user chose one, or
 * on a random hour (04–09 UTC) and minute. The random default spreads load
 * across the scheduler's ticks.
 */
export function computeNextCheckAt(
  interval: ScheduledRankTrackingInterval,
  previousNextCheckAt?: string | null,
  chosenTime?: RankCheckScheduleTime,
): string {
  const now = Date.now();
  const scheduleTime = chosenTime && scheduleTimeInUtc(chosenTime, now);

  if (interval === "monthly") {
    if (previousNextCheckAt) {
      const anchor = new Date(previousNextCheckAt);
      const year = anchor.getUTCFullYear();
      const dayShift = monthlyAnchorDayShift(anchor);
      const time = {
        hour: anchor.getUTCHours(),
        minute: anchor.getUTCMinutes(),
      };
      // A +1 anchor sits on the 1st, which belongs to the month before it.
      let month = anchor.getUTCMonth() + (dayShift === 1 ? 0 : 1);
      let nextDate = monthEndWithTime(year, month, dayShift, time);
      while (nextDate.getTime() <= now) {
        month += 1;
        nextDate = monthEndWithTime(year, month, dayShift, time);
      }
      return nextDate.toISOString();
    }

    const time = {
      hour: scheduleTime?.hour ?? 4 + Math.floor(Math.random() * 6),
      minute: scheduleTime?.minute ?? Math.floor(Math.random() * 60),
    };
    const dayShift = scheduleTime?.dayShift ?? 0;
    const today = new Date(now);
    const year = today.getUTCFullYear();
    // Start a month back: a +1 shift puts last month's run early in this one.
    let month = today.getUTCMonth() - 1;
    let nextDate = monthEndWithTime(year, month, dayShift, time);
    while (nextDate.getTime() <= now) {
      month += 1;
      nextDate = monthEndWithTime(year, month, dayShift, time);
    }
    return nextDate.toISOString();
  }

  const daysAhead = interval === "daily" ? 1 : 7;

  if (previousNextCheckAt) {
    const anchor = new Date(previousNextCheckAt).getTime();
    const intervalMs = daysAhead * 86_400_000;
    const steps = Math.floor(Math.max(0, now - anchor) / intervalMs) + 1;
    return new Date(anchor + steps * intervalMs).toISOString();
  }

  if (scheduleTime) {
    // Next occurrence of the chosen time, so a pick later today runs today.
    const nextDate = new Date(now);
    nextDate.setUTCHours(scheduleTime.hour, scheduleTime.minute, 0, 0);
    const weekday = interval === "weekly" ? scheduleTime.weekday : undefined;
    if (weekday !== undefined) {
      const daysUntilWeekday = (weekday - nextDate.getUTCDay() + 7) % 7;
      nextDate.setUTCDate(nextDate.getUTCDate() + daysUntilWeekday);
    }
    if (nextDate.getTime() <= now) {
      nextDate.setUTCDate(
        nextDate.getUTCDate() + (weekday === undefined ? 1 : 7),
      );
    }
    return nextDate.toISOString();
  }

  const nextDate = new Date();
  nextDate.setUTCDate(nextDate.getUTCDate() + daysAhead);
  const hour = 4 + Math.floor(Math.random() * 6);
  const minute = Math.floor(Math.random() * 60);
  nextDate.setUTCHours(hour, minute, 0, 0);
  return nextDate.toISOString();
}

// ---------------------------------------------------------------------------
// Display labels
// ---------------------------------------------------------------------------

export function devicesLabel(devices: RankTrackingConfig["devices"]): string {
  if (devices === "both") return "Desktop + Mobile";
  return devices === "desktop" ? "Desktop" : "Mobile";
}

export function scheduleLabel(
  interval: RankTrackingConfig["scheduleInterval"],
): string {
  if (interval === "daily") return "Daily";
  if (interval === "weekly") return "Weekly";
  if (interval === "monthly") return "Monthly";
  return "Manual";
}

/** Older failed runs stored "AppError: Insufficient credits for rank check". */
export function isOutOfCreditsRunError(errorMessage: string | null): boolean {
  return /insufficient.credits/i.test(errorMessage ?? "");
}

export function devicesCount(devices: RankTrackingConfig["devices"]): number {
  return devices === "both" ? 2 : 1;
}
