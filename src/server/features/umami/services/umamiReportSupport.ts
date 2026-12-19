import { dayRangeMs } from "@/server/features/analytics/analyticsDates";
import { mapApiKeyProviderError } from "@/server/features/analytics/apiKeyProviderErrors";
import {
  MAX_ROWS,
  numberOrNull,
  type ReportRow,
} from "@/server/features/analytics/keyProviderReports";
import {
  AnalyticsErrorCode,
  AnalyticsReportError,
} from "@/server/lib/analyticsErrors";
import type { UmamiMetricRow, UmamiRange } from "@/server/lib/umamiClient";
import { AnalyticsProvider } from "@/shared/analytics";

// What every Umami report shares: how it decides what counts as organic
// search, its metric rows and error mapping.

export const ORGANIC_DEFINITION =
  "Umami's Organic Search channel: visits from a search engine (Google, Bing, DuckDuckGo, Ecosia, Baidu, MSN, Brave Search or Yandex) with no paid click ID or paid UTM medium. It is Umami's own grouping, so counts won't match Google Analytics exactly.";
export const SEARCH_REFERRER_DEFINITION =
  "Umami can't filter by channel, so these count visits that arrived from the search engines of its Organic Search channel, leaving out URLs with a paid click ID. They can differ slightly from the Organic Search totals, and Umami reports no bounce rate or time on site for them.";
export const REFERRER_DEFINITION =
  "Umami counts the visits each referring domain brought, and reports no bounce rate or time on site for them. Direct visits have no referrer and aren't listed.";
export const CAMPAIGN_DEFINITION =
  "Umami counts the visits each UTM campaign brought, and reports no bounce rate or time on site for them. Visits without a campaign aren't listed.";
export const CONVERSIONS_DEFINITION =
  "Umami has no conversion flag, so these are the website's custom events, from every channel. Decide which of them are conversions.";

// Umami's own lists (src/lib/constants.ts, SEARCH_DOMAINS and PAID_AD_PARAMS),
// matched the way its channel query matches them: anywhere in the value.
const SEARCH_DOMAINS = [
  "baidu.com",
  "bing.com",
  "duckduckgo.com",
  "ecosia.org",
  "google.",
  "msn.com",
  "search.brave.com",
  "yandex.",
];
const PAID_AD_PARAMS = [
  "ad_id=",
  "aid=",
  "dclid=",
  "epik=",
  "gclid=",
  "li_fat_id=",
  "msclkid=",
  "ob_click_id=",
  "pc_id=",
  "rdt_cid=",
  "scid=",
  "ttclid=",
  "twclid=",
  "utm_medium=cpc",
  "utm_medium=paid",
  "utm_medium=paid_social",
  "utm_source=google",
];
const anyOf = (values: string[]) =>
  values.map((value) => value.replace(/[.]/g, "\\.")).join("|");
export const SEARCH_REFERRER_FILTERS = {
  referrer: `re.${anyOf(SEARCH_DOMAINS)}`,
  query: `nre.${anyOf(PAID_AD_PARAMS)}`,
};
export const ORGANIC_CHANNEL = "organicSearch";
// One row past the cap, so a report that reaches it says so (row_cap_reached).
export const ROW_LIMIT = MAX_ROWS + 1;
// A site tracked on more hostnames than this is read on its busiest ones.
export const MAX_HOSTNAMES = 10;

export const VISIT_METRICS = [
  "visits",
  "visitors",
  "pageviews",
  "bounceRate",
  "avgVisitDuration",
] as const;
export const COUNT_METRICS = ["visits", "visitors"] as const;

export function mapUmamiError(error: unknown): never {
  mapApiKeyProviderError(
    error,
    AnalyticsProvider.Umami,
    "Connect Umami again with an API key from a user who can view this website.",
  );
}

export function unsupported(message: string): never {
  throw new AnalyticsReportError(AnalyticsErrorCode.OptionUnsupported, message);
}

function ratio(part: number | null, whole: number | null): number | null {
  return part === null || !whole ? null : part / whole;
}

/** A metric row's visit metrics, with bounce rate and average visit seconds. */
export function visitMetrics(row: UmamiMetricRow | undefined): ReportRow {
  const visits = numberOrNull(row?.visits) ?? 0;
  return {
    visits,
    visitors: numberOrNull(row?.visitors) ?? 0,
    pageviews: numberOrNull(row?.pageviews) ?? 0,
    bounceRate: ratio(numberOrNull(row?.bounces), visits),
    avgVisitDuration: ratio(numberOrNull(row?.totaltime), visits),
  };
}

export function countMetrics(row: UmamiMetricRow) {
  return {
    visits: numberOrNull(row.visits),
    visitors: numberOrNull(row.visitors),
  };
}

export function umamiRange(
  range: { startDate: string; endDate: string },
  timeZone: string,
): UmamiRange {
  return { ...dayRangeMs(range, timeZone), timeZone };
}
