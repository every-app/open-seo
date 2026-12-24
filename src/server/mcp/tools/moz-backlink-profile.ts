import { uniqueBy } from "remeda";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { MozBacklinksService } from "@/server/features/backlinks/services/MozBacklinksService";
import type { MozLinkRow } from "@/server/features/backlinks/services/mozBacklinksSchema";
import { parseFilterTerms } from "@/server/lib/dataforseo/filters";
import { AppError } from "@/server/lib/errors";
import { MOZ_HIGH_SPAM, MOZ_PAGE_ROWS } from "@/shared/dataProviders";
import type { BacklinksRowsFilters } from "@/types/schemas/backlinks";
import { mozBatch, type ProfileInput } from "./backlink-provider";

function inRange(value: number | null, min?: number, max?: number) {
  if (value == null) return min == null && max == null;
  return (min == null || value >= min) && (max == null || value <= max);
}

// The index handles follow and status. Apply the remaining filters to this
// batch before grouping so a rejected page can't hide a match from its host.
function filterLinks(
  rows: MozLinkRow[],
  f: BacklinksRowsFilters,
  hideSpam: boolean,
  targetHost: string | null,
) {
  const include = parseFilterTerms(f.include);
  const exclude = parseFilterTerms(f.exclude);
  const domain = f.domainFrom?.trim().toLowerCase();
  return rows.filter((row) => {
    const url = row.sourceUrl.toLowerCase();
    return (
      (!targetHost ||
        URL.parse(row.targetUrl)?.hostname.replace(/\.$/, "") === targetHost) &&
      (!domain || sourceHost(row) === domain) &&
      (!include.length || include.some((term) => url.includes(term))) &&
      !exclude.some((term) => url.includes(term)) &&
      (!hideSpam ||
        row.sourceSpamScore == null ||
        row.sourceSpamScore < MOZ_HIGH_SPAM) &&
      inRange(row.sourceDomainAuthority, f.minDomainRank, f.maxDomainRank) &&
      inRange(
        row.sourcePageAuthority,
        f.minPageAuthority,
        f.maxPageAuthority,
      ) &&
      inRange(row.sourceSpamScore, f.minSpamScore, f.maxSpamScore)
    );
  });
}

// MCP's domainFrom is an exact host. The web view combines www and the apex.
function sourceHost(row: MozLinkRow) {
  return URL.parse(row.sourceUrl)?.hostname ?? row.sourceDomain;
}

function profileRow(row: MozLinkRow) {
  return {
    domainFrom: sourceHost(row),
    urlFrom: row.sourceUrl,
    urlTo: row.targetUrl,
    anchor: row.anchorText,
    isDofollow: !row.nofollow,
    domainFromRank: row.sourceDomainAuthority,
    pageFromRank: row.sourcePageAuthority,
    spamScore: row.sourceSpamScore,
    firstSeen: row.firstSeen,
    lastSeen: row.lastSeen,
    isLost: row.lostAt != null,
    lostAt: row.lostAt,
    redirect: row.redirect,
    rank: null,
    itemType: null,
    relAttributes: null,
    isBroken: null,
    linksCount: null,
  };
}

export async function mozProfile(
  input: ProfileInput,
  billing: BillingCustomerContext,
  hideSpam: boolean,
  cursor?: string,
) {
  const { filters, sortField, target, scope, status } = input;
  if (input.page !== 1 || input.pageSize !== MOZ_PAGE_ROWS)
    throw new AppError(
      "VALIDATION_ERROR",
      "Omit page and pageSize for 50-row batches. To continue, pass backlinks.nextCursor as cursor. For numbered pages or larger batches, restart with provider=dataforseo.",
    );
  if (
    input.sortOrder !== "desc" ||
    sortField === "rank" ||
    sortField === "firstSeen"
  )
    throw new AppError(
      "VALIDATION_ERROR",
      "Omit sortField and sortOrder to sort by pageAuthority descending. For firstSeen, rank or ascending order, restart with provider=dataforseo.",
    );
  if (
    filters.hideBroken ||
    filters.minLinkAuthority != null ||
    filters.maxLinkAuthority != null
  )
    throw new AppError(
      "VALIDATION_ERROR",
      "Remove hideBroken and the link authority filters (minLinkAuthority and maxLinkAuthority), or restart with provider=dataforseo.",
    );

  const sort = sortField === "domainRank" ? "domainAuthority" : sortField;
  const page = await MozBacklinksService.linksPage(
    {
      target,
      scope,
      status,
      cursor,
      limit: MOZ_PAGE_ROWS,
      sortField: sort,
      follow: filters.linkType === "dofollow" ? "follow" : filters.linkType,
    },
    billing,
  );
  const matches = filterLinks(
    page.rows,
    filters,
    hideSpam,
    page.scope === "domain" ? page.displayTarget : null,
  );
  const rows =
    input.mode === "one_per_domain" ? uniqueBy(matches, sourceHost) : matches;
  return {
    sort,
    displayTarget: page.displayTarget,
    scope: page.scope,
    backlinks: {
      ...mozBatch(rows.map(profileRow), page.nextCursor),
      nextCursor: page.nextCursor,
    },
  };
}
