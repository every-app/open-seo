import {
  GscNotConnectedError,
  GscService,
  isExpectedGrantFailure,
} from "@/server/features/gsc/services/GscService";
import type { GscPerformanceFilter } from "@/server/features/gsc/searchAnalytics";
import { buildClickChanges } from "@/server/features/gsc/searchPerformanceReport";
import { RankTrackingRepository } from "@/server/features/rank-tracking/repositories/RankTrackingRepository";
import { WrappedRepository } from "@/server/features/wrapped/WrappedRepository";
import {
  findWins,
  resolveWrappedPeriod,
  summarizeRankings,
  summarizeSearch,
  weeklyTop10,
  weeklyTotals,
  type WrappedPeriod,
} from "@/server/features/wrapped/wrappedPerformance";
import { z } from "zod";
import { DashboardCacheService } from "@/server/features/dashboard/services/DashboardCacheService";
import type { GscConnection } from "@/server/features/gsc/repositories/GscConnectionRepository";
import type { EnsuredProject } from "@/middleware/ensure-user/types";
import {
  formatGscPlatformLabel,
  GSC_PLATFORM_PREFIX,
  isGscPlatformProperty,
} from "@/shared/gsc";
import { WrappedPeriodMode } from "@/shared/seo-wrapped";
import { normalizeDomain } from "@/types/schemas/domain";

// The baseline and the period, one row per day: at most 2 × 240 days.
const DAILY_ROW_LIMIT = 500;
// Each period's top rows by clicks, compared to find the biggest gain.
const COMPARISON_ROW_LIMIT = 1000;

/** Search Console rows for the project, or null when it isn't connected or
 *  its grant is gone: the deck then leaves Search Console out. */
async function querySearch(
  projectId: string,
  input: {
    startDate: string;
    endDate: string;
    dimension: "date" | "query" | "page";
    rowLimit: number;
    filters?: GscPerformanceFilter[];
  },
) {
  try {
    const result = await GscService.getPerformance({
      projectId,
      startDate: input.startDate,
      endDate: input.endDate,
      dimensions: [input.dimension],
      rowLimit: input.rowLimit,
      filters: input.filters,
      type: "web",
    });
    return result.rows;
  } catch (error) {
    if (error instanceof GscNotConnectedError || isExpectedGrantFailure(error))
      return null;
    throw error;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Only the trackers for the project's own site: a tracker for a competitor
// or a client's other site would count their rankings as the project's.
async function getRankings(project: WrappedProject, period: WrappedPeriod) {
  const sinceDate = period.startDate;
  const sinceDays = Math.ceil(
    (Date.now() - Date.parse(`${sinceDate}T00:00:00Z`)) / DAY_MS,
  );
  const domain = project.domain && normalizeDomain(project.domain);
  const configs = (
    await RankTrackingRepository.getConfigsForProject(project.id)
  ).filter((config) => normalizeDomain(config.domain) === domain);
  const perConfig = await Promise.all(
    configs.map(async (config) => {
      const [keywords, earliest, latest, trend] = await Promise.all([
        RankTrackingRepository.getKeywordsForConfig(config.id),
        RankTrackingRepository.getEarliestSnapshotsSince(config.id, sinceDate),
        RankTrackingRepository.getLatestSnapshotsForKeywords(config.id),
        RankTrackingRepository.getConfigTrend(
          config.id,
          config.devices === "mobile" ? "mobile" : "desktop",
          sinceDays,
        ),
      ]);
      // Snapshots outlive removed keywords; only the ones still tracked count.
      const tracked = new Set(keywords.map((keyword) => keyword.id));
      const keep = (row: { trackingKeywordId: string }) =>
        tracked.has(row.trackingKeywordId);
      return {
        earliest: earliest.filter(keep),
        latest: latest.filter(keep),
        runs: trend.map((run) => ({
          checkedAt: run.checkedAt,
          top10: Number(run.top3) + Number(run.top4to10),
        })),
      };
    }),
  );
  const rankings = summarizeRankings(
    perConfig.flatMap((config) => config.earliest),
    perConfig.flatMap((config) => config.latest),
  );
  return (
    rankings && {
      ...rankings,
      weeklyTop10: weeklyTop10(
        perConfig.map((config) => config.runs),
        period,
      ),
    }
  );
}

function rowClicks(row: { clicks: number }) {
  return row.clicks;
}

// Letters and digits only, lowercased: "Open SEO" and "open-seo" both
// become "openseo".
function squash(text: string) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/** Whether a query names the project, by its name or its domain's first
 *  label, ignoring spaces and punctuation: "open seo github" for OpenSEO. */
function isBranded(query: string, project: WrappedProject) {
  const names = [project.name, project.domain?.split(".")[0] ?? ""]
    .map(squash)
    // A very short name would match unrelated searches.
    .filter((name) => name.length >= 4);
  const text = squash(query);
  return names.some((name) => text.includes(name));
}

// The query and the page that gained the most clicks over the baseline, each
// with its clicks per week across both periods. The query is the biggest
// gainer that doesn't name the project, when one grew: "acme login" is rarely
// the news.
async function getSearchHighlights(
  project: WrappedProject,
  period: WrappedPeriod,
) {
  const projectId = project.id;
  const current = { startDate: period.startDate, endDate: period.endDate };
  const baseline = {
    startDate: period.baselineStartDate,
    endDate: period.baselineEndDate,
  };
  const rowLimit = COMPARISON_ROW_LIMIT;
  const [queries, prevQueries, pages, prevPages] = await Promise.all([
    querySearch(projectId, { ...current, dimension: "query", rowLimit }),
    querySearch(projectId, { ...baseline, dimension: "query", rowLimit }),
    querySearch(projectId, { ...current, dimension: "page", rowLimit }),
    querySearch(projectId, { ...baseline, dimension: "page", rowLimit }),
  ]);
  const topGain = async (
    dimension: "query" | "page",
    rows: typeof queries,
    prevRows: typeof queries,
  ) => {
    if (!rows || !prevRows) return null;
    const changes = buildClickChanges(rows, prevRows, rowLimit).gained;
    const gained =
      dimension === "query"
        ? (changes.find((change) => !isBranded(change.key, project)) ??
          changes[0])
        : changes[0];
    if (!gained) return null;
    const daily = await querySearch(projectId, {
      startDate: period.baselineStartDate,
      endDate: period.endDate,
      dimension: "date",
      rowLimit: DAILY_ROW_LIMIT,
      filters: [{ dimension, operator: "equals", expression: gained.key }],
    });
    return {
      key: gained.key,
      clicks: gained.clicks,
      prevClicks: gained.prevClicks,
      weeklyClicks: weeklyTotals(daily ?? [], period, rowClicks),
      prevWeeklyClicks: weeklyTotals(
        daily ?? [],
        { startDate: period.baselineStartDate, days: period.days },
        rowClicks,
      ),
    };
  };
  const [topQuery, topPage] = await Promise.all([
    topGain("query", queries, prevQueries),
    topGain("page", pages, prevPages),
  ]);
  return { topQuery, topPage };
}

type WrappedProject = Pick<
  EnsuredProject,
  "id" | "organizationId" | "name" | "domain" | "createdAt"
>;

/** Search Console, rank tracking and activity compared across the period,
 *  the wins, and the biggest gains. A project made without a website, by
 *  someone who went straight to SEO Wrapped, goes by its Search Console
 *  property. */
async function buildDeck(project: WrappedProject, connection: GscConnection) {
  const site = {
    ...project,
    domain:
      project.domain ??
      (isGscPlatformProperty(connection.siteUrl)
        ? (formatGscPlatformLabel({
            platform: connection.platform,
            handle: connection.platformHandle,
          }) ?? connection.siteUrl.slice(GSC_PLATFORM_PREFIX.length))
        : normalizeDomain(connection.siteUrl.replace(/^sc-domain:/, ""))),
  };
  const period = resolveWrappedPeriod(site.createdAt);
  const [dailyRows, rankings] = await Promise.all([
    querySearch(site.id, {
      startDate: period.baselineStartDate,
      endDate: period.endDate,
      dimension: "date",
      rowLimit: DAILY_ROW_LIMIT,
    }),
    getRankings(site, period),
  ]);
  const search = dailyRows ? summarizeSearch(dailyRows, period) : null;
  const [highlights, activity] = await Promise.all([
    search ? getSearchHighlights(site, period) : null,
    // A new project's few days of work would sit oddly on a deck that
    // covers the months before it.
    period.mode === WrappedPeriodMode.New
      ? null
      : WrappedRepository.getActivity(site.id, period.startDate),
  ]);
  return {
    period,
    wins: findWins(search, rankings),
    project: { name: site.name, domain: site.domain },
    search: search && {
      ...search,
      topQuery: highlights?.topQuery ?? null,
      topPage: highlights?.topPage ?? null,
    },
    rankings,
    activity,
  };
}

type WrappedDeck = Awaited<ReturnType<typeof buildDeck>>;

// Bump when the deck's shape changes, so no reader gets an old one.
const DECK_CACHE_VERSION = "v1";

/** The project's SEO Wrapped deck, worked out once per Search Console
 *  connection and kept: the popup check on every app open reads it instead
 *  of querying Google again. It sits with the project's other Search Console
 *  copies, which disconnecting or deleting the project removes. Null until
 *  the project has a Search Console property. */
async function getDeck(project: WrappedProject) {
  const connection = await GscService.getConnection(project.id);
  if (!connection) return null;
  const { value } = await DashboardCacheService.readThrough({
    namespace: DashboardCacheService.gscNamespace(project.id, "wrapped"),
    organizationId: project.organizationId,
    params: {
      version: DECK_CACHE_VERSION,
      siteUrl: connection.siteUrl,
      accountId: connection.gscAccountId,
      updatedAt: connection.updatedAt,
    },
    // Only this function writes the entry.
    schema: z.custom<WrappedDeck>(),
    maxAgeMs: Number.POSITIVE_INFINITY,
    // Connected without Search Console numbers means the Google grant is
    // gone; reconnecting only rewrites the account row, not the key.
    shouldCache: (deck) => deck.search !== null,
    load: () => buildDeck(project, connection),
  });
  return value;
}

/** The deck only when the project grew, which is all the one-time popup
 *  shows. */
async function getPositiveDeck(project: WrappedProject) {
  const deck = await getDeck(project);
  return deck && deck.wins.length > 0 ? deck : null;
}

export const WrappedService = { getDeck, getPositiveDeck };
