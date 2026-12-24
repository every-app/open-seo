import { AppError } from "@/server/lib/errors";
import type { MozSiteQuery } from "@/server/lib/moz/core";
import { parseResearchTarget } from "@/shared/researchScope";
import {
  MOZ_SUBFOLDER_UNSUPPORTED_MESSAGE,
  toMozScope,
  type MozResearchScope,
} from "@/shared/dataProviders";
import {
  resolveBacklinksScope,
  type BacklinksScopeWithLegacy,
} from "@/types/schemas/backlinks";

/** Which `*_to_<level>` family of a Moz site_metrics object a scope reads. */
export type MozMetricsLevel = "page" | "subdomain" | "root_domain";

export type MozBacklinksTarget = {
  siteQuery: MozSiteQuery;
  scope: MozResearchScope;
  displayTarget: string;
  level: MozMetricsLevel;
};

/**
 * Maps a research target onto a Moz site query. Subdomains scope is Moz's
 * root domain; Domain scope is the hostname as entered as a Moz subdomain
 * (Moz treats a bare apex host as the whole domain, so host-only numbers for
 * an apex come from the `*_to_subdomain` metrics rather than the lists);
 * Exact URL is a Moz url. A path with no explicit scope defaults to the exact
 * page rather than the subfolder Moz cannot serve.
 */
export function normalizeMozBacklinksTarget(
  input: string,
  options: { scope?: BacklinksScopeWithLegacy } = {},
): MozBacklinksTarget {
  const trimmed = input.trim();
  if (
    /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) &&
    !/^https?:\/\//i.test(trimmed)
  ) {
    throw new AppError("VALIDATION_ERROR", "Enter an HTTP or HTTPS URL.");
  }
  const requestedScope = options.scope
    ? resolveBacklinksScope(options.scope)
    : undefined;
  if (requestedScope === "subfolder") {
    throw new AppError("VALIDATION_ERROR", MOZ_SUBFOLDER_UNSUPPORTED_MESSAGE);
  }

  const parsed = parseResearchTarget(trimmed, requestedScope);
  if (!parsed.ok) {
    throw new AppError("VALIDATION_ERROR", parsed.message);
  }
  const target = parsed.target;
  const scope = toMozScope(target.scope, trimmed);

  if (scope !== "exact_url") {
    // A terminal DNS dot identifies the same host. Leave page URLs intact.
    const root = scope === "subdomains";
    const host = (root ? target.hostname : target.urlHostname).replace(
      /\.$/,
      "",
    );
    return {
      siteQuery: { query: host, scope: root ? "domain" : "subdomain" },
      scope,
      displayTarget: host,
      level: root ? "root_domain" : "subdomain",
    };
  }

  // Query strings and fragments would target a different page than the one
  // the user sees, so a page lookup rejects them rather than dropping them.
  if (/[?#]/.test(trimmed)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Page URLs with query strings or fragments are not supported",
    );
  }
  const pageUrl = new URL(
    /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`,
  ).href;
  return {
    siteQuery: { query: pageUrl, scope: "url" },
    scope,
    displayTarget: pageUrl,
    level: "page",
  };
}
