import { mapApiKeyProviderError } from "@/server/features/analytics/apiKeyProviderErrors";
import type { ReportRow } from "@/server/features/analytics/keyProviderReports";
import type {
  RybbitFilter,
  RybbitGoal,
  RybbitMetricRow,
  RybbitOverview,
} from "@/server/lib/rybbitClient";
import { AnalyticsProvider } from "@/shared/analytics";

// What every Rybbit report shares: how it decides what counts as organic
// search, its metric rows and error mapping.

export const ORGANIC_DEFINITION =
  "Rybbit's Organic Search channel: sessions that first arrived from a search engine with no paid click ID or paid UTM tag. AI assistants are a separate channel. It is Rybbit's own grouping, so counts won't match Google Analytics exactly.";
export const REFERRER_DEFINITION =
  "Rybbit counts a session under the first domain that referred it. Sessions with no referrer aren't listed.";
export const CAMPAIGN_DEFINITION =
  "Rybbit counts a session under its first UTM campaign. Sessions without a campaign aren't listed.";
export const CONVERSIONS_DEFINITION =
  "Rybbit's goals: the pages, custom events and interactions set up as goals for the site. Conversions are the sessions that completed a goal, and the conversion rate is their share of the sessions counted.";
export const NO_GOALS_NOTE =
  "This site has no goals. Create one in Rybbit from a page or custom event to see conversions here.";

export const ORGANIC_FILTER: RybbitFilter = {
  parameter: "channel",
  value: "Organic Search",
};
// A site tracked on more hostnames than this is read on its busiest ones.
export const MAX_HOSTNAMES = 10;
// Rybbit has no goals-by-page report, so goals are read once per landing page,
// for its busiest ones. Rybbit Cloud allows bursts of 50 requests, so a site
// whose goals take several requests is read on fewer pages.
export const MAX_CONVERSION_PAGES = 20;

export const SESSION_METRICS = [
  "sessions",
  "users",
  "pageviews",
  "pagesPerSession",
  "bounceRate",
  "avgSessionDuration",
] as const;
export const ACQUISITION_METRICS = [
  "sessions",
  "pageviews",
  "bounceRate",
] as const;
export const LANDING_PAGE_METRICS = [
  "sessions",
  "bounceRate",
  "avgTimeOnPage",
] as const;
export const CONVERSION_METRICS = [
  "conversions",
  "sessions",
  "conversionRate",
] as const;

export function mapRybbitError(error: unknown): never {
  mapApiKeyProviderError(
    error,
    AnalyticsProvider.Rybbit,
    "Connect Rybbit again with an API key that can read this site. A key limited to scopes needs analytics:read and goals:read.",
  );
}

/** Rybbit's bounce rates are percentages; reports carry them as ratios. */
function percentToRatio(value: number | null | undefined): number | null {
  return value == null ? null : value / 100;
}

export function sessionMetrics(row: RybbitOverview): ReportRow {
  // A day with no sessions has no averages; Rybbit's series says 0.
  const empty = row.sessions === 0;
  return {
    sessions: row.sessions,
    users: row.users,
    pageviews: row.pageviews,
    pagesPerSession: empty ? null : row.pages_per_session,
    bounceRate: empty ? null : percentToRatio(row.bounce_rate),
    avgSessionDuration: empty ? null : row.session_duration,
  };
}

export function acquisitionMetrics(row: RybbitMetricRow): ReportRow {
  return {
    sessions: row.count,
    pageviews: row.pageviews ?? null,
    bounceRate: percentToRatio(row.bounce_rate),
  };
}

export function landingPageMetrics(row: RybbitMetricRow) {
  return {
    sessions: row.count,
    bounceRate: percentToRatio(row.bounce_rate),
    avgTimeOnPage: row.time_on_page_seconds ?? null,
  };
}

/** A goal's name, or what it matches when it was saved without one. */
function goalName({ name, config, goalType }: RybbitGoal): string {
  return name || config.eventName || config.pathPattern || goalType;
}

export function goalRow(goal: RybbitGoal) {
  return {
    goal: goalName(goal),
    goalType: goal.goalType,
    conversions: goal.total_conversions,
    sessions: goal.total_sessions,
    conversionRate:
      goal.total_sessions === 0
        ? null
        : goal.total_conversions / goal.total_sessions,
  };
}
