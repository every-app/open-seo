import {
  AnalyticsErrorCode,
  AnalyticsReportError,
} from "@/server/lib/analyticsErrors";

// Date rules every analytics provider's reports share: inclusive YYYY-MM-DD
// ranges in the source's own time zone, ending on its last complete day.

type DateRange = { startDate: string; endDate: string };

const DAY_MILLISECONDS = 86_400_000;

// The longest range a report reads, and the earliest day one can start, so a
// range and the equal-length period before it stay bounded for every provider.
const MAX_REPORT_DAYS = 731;
const EARLIEST_REPORT_DATE = "2000-01-01";

export function shiftDate(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.valueOf())) throw new RangeError("Invalid date.");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function dateInTimeZone(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const byType = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return `${byType.year}-${byType.month}-${byType.day}`;
}

function inclusiveDays(startDate: string, endDate: string): number {
  const start = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${endDate}T00:00:00.000Z`);
  return Math.round((end.valueOf() - start.valueOf()) / DAY_MILLISECONDS) + 1;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseDate(value: string): Date | null {
  if (!DATE_PATTERN.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.valueOf()) ||
    date.toISOString().slice(0, 10) !== value
    ? null
    : date;
}

export function resolveReportDateRange(
  input: { startDate?: string; endDate?: string },
  timeZone: string,
  now: Date = new Date(),
) {
  if (Boolean(input.startDate) !== Boolean(input.endDate)) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.ValidationError,
      "Provide both startDate and endDate, or neither.",
    );
  }
  const requestedDateRange =
    input.startDate && input.endDate
      ? { startDate: input.startDate, endDate: input.endDate }
      : null;
  if (
    requestedDateRange &&
    (!parseDate(requestedDateRange.startDate) ||
      !parseDate(requestedDateRange.endDate) ||
      requestedDateRange.startDate > requestedDateRange.endDate ||
      requestedDateRange.startDate < EARLIEST_REPORT_DATE)
  ) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.ValidationError,
      `Dates must be valid YYYY-MM-DD values from ${EARLIEST_REPORT_DATE}, with startDate on or before endDate.`,
    );
  }

  const lastCompleteDay = shiftDate(dateInTimeZone(now, timeZone), -1);
  let endDate = requestedDateRange?.endDate ?? lastCompleteDay;
  const startDate = requestedDateRange?.startDate ?? shiftDate(endDate, -27);
  const warnings: string[] = [];
  if (endDate > lastCompleteDay) {
    endDate = lastCompleteDay;
    warnings.push("end_date_clamped");
  }
  if (startDate > endDate) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.ValidationError,
      "The resolved startDate is after the last complete Analytics day.",
    );
  }
  if (inclusiveDays(startDate, endDate) > MAX_REPORT_DAYS) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.ValidationError,
      `A report covers at most ${MAX_REPORT_DAYS} days. Shorten the date range.`,
    );
  }
  return {
    requestedDateRange,
    resolvedDateRange: { startDate, endDate },
    warnings,
  };
}

export function previousPeriod(range: DateRange): DateRange {
  const days = inclusiveDays(range.startDate, range.endDate);
  const endDate = shiftDate(range.startDate, -1);
  return { startDate: shiftDate(endDate, -(days - 1)), endDate };
}

export function comparisonValue(
  current: number | null,
  previous: number | null,
) {
  const absoluteChange =
    current != null && previous != null ? current - previous : null;
  return {
    current,
    previous,
    absoluteChange,
    percentChange:
      absoluteChange != null && previous != null && previous !== 0
        ? absoluteChange / previous
        : null,
  };
}

/** The first instant of `date` in `timeZone`: 00:00, or the end of a DST gap. */
export function startOfDayMs(date: string, timeZone: string): number {
  const wallClock = Date.parse(`${date}T00:00:00.000Z`);
  const offsetAt = (instant: number) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
        .formatToParts(instant)
        .map((part) => [part.type, Number(part.value)]),
    );
    return (
      Date.UTC(
        parts.year,
        parts.month - 1,
        parts.day,
        parts.hour,
        parts.minute,
        parts.second,
      ) - instant
    );
  };
  // A second pass corrects the guess when a DST change falls in between.
  const guess = wallClock - offsetAt(wallClock);
  const corrected = wallClock - offsetAt(guess);
  // Where clocks spring forward at midnight, 00:00 doesn't exist and the day
  // starts at the first instant after the gap, which is the guess.
  return dateInTimeZone(new Date(corrected), timeZone) === date
    ? corrected
    : guess;
}

/** An inclusive day range in `timeZone` as epoch milliseconds, end inclusive. */
export function dayRangeMs(range: DateRange, timeZone: string) {
  return {
    startAt: startOfDayMs(range.startDate, timeZone),
    endAt: startOfDayMs(shiftDate(range.endDate, 1), timeZone) - 1,
  };
}
