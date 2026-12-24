import { sortBy } from "remeda";
import type {
  MozHistories,
  MozLink,
  MozLinkingDomain,
  MozSiteMetrics,
} from "@/server/lib/moz/backlinks";
import type {
  MozBacklinksTarget,
  MozMetricsLevel,
} from "@/server/lib/moz/siteQuery";
import type { MozBacklinksOverviewResult } from "@/server/features/backlinks/services/mozBacklinksSchema";

// Maps Moz responses onto the backlinks feature's result shapes.

const TREND_MONTHS = 12;

export function authorityMetric(level: MozMetricsLevel) {
  return level === "page" ? "page_authority" : "domain_authority";
}

/** Moz pages carry no scheme ("www.example.com/path"). */
function pageUrl(page: string): string {
  return /^https?:\/\//i.test(page) ? page : `https://${page}`;
}

/** Moz reports -1 when it has no Spam Score for a site. */
function spamScore(value: number | null | undefined): number | null {
  return value == null || value < 0 ? null : value;
}

/** Moz reports 0 for a page it has not crawled. */
function httpCode(value: number | null | undefined): number | null {
  return value ? value : null;
}

/**
 * Moz keeps a link's old disappeared date after the link comes back, so a
 * link is lost only when it disappeared after it was last seen.
 */
function lostAt(link: MozLink): string | null {
  const disappeared = link.date_disappeared || null;
  if (!disappeared) return null;
  return link.date_last_seen && link.date_last_seen > disappeared
    ? null
    : disappeared;
}

export function mapLinkRow(link: MozLink) {
  const source = link.source_site_metrics;
  return {
    sourceUrl: pageUrl(source.page),
    sourceDomain: source.root_domain,
    sourcePageAuthority: source.page_authority ?? null,
    sourceDomainAuthority: source.domain_authority ?? null,
    sourceSpamScore: spamScore(source.spam_score),
    targetUrl: pageUrl(link.target_site_metrics.page),
    anchorText: link.anchor_text ?? null,
    firstSeen: link.date_first_seen || null,
    lastSeen: link.date_last_seen || null,
    lostAt: lostAt(link),
    nofollow: link.nofollow ?? false,
    redirect: link.redirect ?? false,
  };
}

export function mapLinkingDomainRow(domain: MozLinkingDomain) {
  const site = domain.site_metrics;
  return {
    domain: site.root_domain,
    domainAuthority: site.domain_authority ?? null,
    spamScore: spamScore(site.spam_score),
    linkingPages: domain.targeted_pages ?? null,
    nofollowPages: domain.targeted_nofollow_pages ?? null,
    redirectPages: domain.targeted_redirect_pages ?? null,
    lostPages: domain.targeted_deleted_pages ?? null,
  };
}

export function mapTopPageRow(page: MozSiteMetrics) {
  return {
    page: pageUrl(page.page),
    title: page.title || null,
    pageAuthority: page.page_authority ?? null,
    linkingDomains: page.root_domains_to_page ?? null,
    externalLinks: page.external_pages_to_page ?? null,
    httpCode: httpCode(page.http_code),
    lastCrawled: page.last_crawled || null,
  };
}

/** Reads the `*_to_<level>` count family the requested scope needs. */
function levelCount(
  metrics: MozSiteMetrics,
  prefix: string,
  level: MozMetricsLevel,
): number | null {
  const value: unknown = metrics[`${prefix}_to_${level}`];
  return typeof value === "number" ? value : null;
}

/** Moz months are "YYYY-MM"; charts parse a full date. */
function monthStart(month: string): string {
  return `${month}-01`;
}

export function buildOverview(
  target: MozBacklinksTarget,
  {
    metrics,
    histories,
    historyErrorCode,
  }: {
    metrics: MozSiteMetrics;
    histories: MozHistories | null;
    historyErrorCode: MozBacklinksOverviewResult["historyErrorCode"];
  },
  now: Date,
): MozBacklinksOverviewResult {
  const { level } = target;
  const linkMetric = `external_pages_to_${level}`;
  const domainMetric = `root_domains_to_${level}`;
  const authority = authorityMetric(level);
  const series = (name: string) =>
    histories?.monthly_history_values?.find((item) => item.metric_name === name)
      ?.metric_values ?? [];
  const deltas = (name: string) =>
    histories?.monthly_history_deltas?.find((item) => item.metric_name === name)
      ?.metric_deltas;

  const months = sortBy(
    [
      ...new Set(
        [
          ...series(linkMetric),
          ...series(domainMetric),
          ...series(authority),
        ].map((point) => point.date),
      ),
    ],
    (month) => month,
  ).slice(-TREND_MONTHS);
  const valueAt = (name: string, month: string) =>
    series(name).find((point) => point.date === month)?.value ?? null;
  const deltaAt = (name: string, kind: "gained" | "lost", month: string) =>
    deltas(name)?.[kind]?.find((point) => point.date === month)?.count ?? 0;

  return {
    provider: "moz",
    target: target.siteQuery.query,
    displayTarget: target.displayTarget,
    scope: target.scope,
    metrics: {
      domainAuthority: metrics.domain_authority ?? null,
      pageAuthority: metrics.page_authority ?? null,
      spamScore: spamScore(metrics.spam_score),
      externalLinks: levelCount(metrics, "external_pages", level),
      nofollowLinks: levelCount(metrics, "external_nofollow_pages", level),
      lostLinks: levelCount(metrics, "deleted_pages", level),
      linkingDomains: levelCount(metrics, "root_domains", level),
      nofollowLinkingDomains: levelCount(
        metrics,
        "nofollow_root_domains",
        level,
      ),
      lostLinkingDomains: levelCount(metrics, "deleted_root_domains", level),
      lastCrawled: metrics.last_crawled || null,
      httpCode: httpCode(metrics.http_code),
      title: metrics.title || null,
    },
    historyErrorCode,
    trends: months.map((month) => ({
      date: monthStart(month),
      backlinks: valueAt(linkMetric, month),
      referringDomains: valueAt(domainMetric, month),
      rank: valueAt(authority, month),
    })),
    newLostTrends:
      !deltas(linkMetric) && !deltas(domainMetric)
        ? []
        : months.map((month) => ({
            date: monthStart(month),
            newBacklinks: deltaAt(linkMetric, "gained", month),
            lostBacklinks: deltaAt(linkMetric, "lost", month),
            newReferringDomains: deltaAt(domainMetric, "gained", month),
            lostReferringDomains: deltaAt(domainMetric, "lost", month),
          })),
    fetchedAt: now.toISOString(),
  };
}
