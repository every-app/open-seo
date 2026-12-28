import { getDomain } from "tldts";
import { normalizeMozBacklinksTarget } from "@/server/lib/moz/siteQuery";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { MozBacklinksService } from "@/server/features/backlinks/services/MozBacklinksService";
import { MOZ_HIGH_SPAM, MOZ_PAGE_ROWS } from "@/shared/dataProviders";
import type { BacklinksLookupInput } from "@/types/schemas/backlinks";
import { mozBatch } from "./backlink-provider";

export async function mozOverview(
  lookup: BacklinksLookupInput,
  billing: BillingCustomerContext,
  hideSpam: boolean,
) {
  // On an apex Moz's domain list can include subdomains. Only the metrics
  // have exact host counts, so don't buy a sample for the wrong scope.
  const normalized = normalizeMozBacklinksTarget(lookup.target, {
    scope: lookup.scope,
  });
  const hostOnlyApex =
    normalized.scope === "domain" &&
    getDomain(normalized.displayTarget) === normalized.displayTarget;
  const [result, domains] = await Promise.all([
    MozBacklinksService.overview(lookup, billing),
    hostOnlyApex
      ? undefined
      : MozBacklinksService.linkingDomainsPage(
          {
            ...lookup,
            limit: MOZ_PAGE_ROWS,
            sortField: "domainAuthority",
          },
          billing,
        ),
  ]);
  const {
    metrics,
    trends,
    newLostTrends,
    displayTarget,
    target,
    scope,
    fetchedAt,
    historyErrorCode,
  } = result;
  const rows = domains?.rows
    .filter(
      (row) =>
        !hideSpam || row.spamScore == null || row.spamScore < MOZ_HIGH_SPAM,
    )
    .map(
      ({
        domain,
        linkingPages,
        domainAuthority,
        spamScore,
        nofollowPages,
        redirectPages,
        lostPages,
      }) => ({
        domain,
        referringPages: linkingPages,
        rank: domainAuthority,
        spamScore,
        nofollowPages,
        redirectPages,
        lostPages,
        backlinks: null,
        brokenBacklinks: null,
        brokenPages: null,
        firstSeen: null,
      }),
    );

  return {
    overview: {
      target,
      displayTarget,
      scope,
      fetchedAt,
      historyErrorCode,
      summary: {
        referringDomains: metrics.linkingDomains,
        referringPages: metrics.externalLinks,
        rank:
          scope === "exact_url"
            ? metrics.pageAuthority
            : metrics.domainAuthority,
        targetSpamScore: metrics.spamScore,
        domainAuthority: metrics.domainAuthority,
        pageAuthority: metrics.pageAuthority,
        nofollowPages: metrics.nofollowLinks,
        lostPages: metrics.lostLinks,
        nofollowReferringDomains: metrics.nofollowLinkingDomains,
        referringDomainsNofollow: metrics.nofollowLinkingDomains,
        referringMainDomainsNofollow: null,
        lostReferringDomains: metrics.lostLinkingDomains,
        lastCrawled: metrics.lastCrawled,
        httpCode: metrics.httpCode,
        title: metrics.title,
        backlinks: null,
        newBacklinks: null,
        lostBacklinks: null,
        newReferringDomains: null,
        brokenBacklinks: null,
        brokenPages: null,
        backlinksSpamScore: null,
      },
      // The charts store both units under the same keys. MCP callers need
      // to distinguish counts of pages from counts of individual links.
      trends: trends.map(({ backlinks, ...point }) => ({
        ...point,
        referringPages: backlinks,
        backlinks: null,
      })),
      newLostTrends: newLostTrends.map(
        ({ newBacklinks, lostBacklinks, ...point }) => ({
          ...point,
          newReferringPages: newBacklinks,
          lostReferringPages: lostBacklinks,
          newBacklinks: null,
          lostBacklinks: null,
        }),
      ),
    },
    referringDomains:
      domains && rows ? mozBatch(rows, domains.nextCursor) : undefined,
  };
}
