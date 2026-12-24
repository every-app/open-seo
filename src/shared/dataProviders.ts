import { z } from "zod";
import { getDomain } from "tldts";
import {
  parseResearchTarget,
  type ResearchScope,
} from "@/shared/researchScope";

export const BACKLINKS_PROVIDERS = ["moz", "dataforseo"] as const;

export type BacklinksProvider = (typeof BACKLINKS_PROVIDERS)[number];

export const backlinksProviderSchema = z.enum(BACKLINKS_PROVIDERS);

export const MOZ_USD_PER_ROW = 0.0007;

/** One Moz list page: Moz returns at most 50 rows per call. */
export const MOZ_PAGE_ROWS = 50;

/** Moz rates a Spam Score of 61% and up as high risk. */
export const MOZ_HIGH_SPAM = 61;

export function mozRowsUsd(rows: number): number {
  return rows * MOZ_USD_PER_ROW;
}

export const BACKLINKS_PROVIDER_LABELS: Record<BacklinksProvider, string> = {
  dataforseo: "DataForSEO",
  moz: "Moz",
};

/**
 * Moz has no path-prefix scope: its "subfolder" is the folder URL itself
 * (verified: moz.com/blog as a subfolder has 492 linking domains, the page
 * has 10,970). So Moz serves three of the four research scopes.
 */
export const MOZ_RESEARCH_SCOPES = [
  "exact_url",
  "domain",
  "subdomains",
] as const satisfies readonly ResearchScope[];

export type MozResearchScope = (typeof MOZ_RESEARCH_SCOPES)[number];

/** The scope Moz serves for a research scope: a subfolder becomes its page. */
export function toMozScope(
  scope: ResearchScope,
  input: string,
): MozResearchScope {
  if (scope === "subdomains") {
    const parsed = parseResearchTarget(input);
    if (parsed.ok) {
      const hostname = parsed.target.hostname.replace(/\.$/, "");
      if (getDomain(hostname) !== hostname) return "domain";
    }
  }
  return scope === "subfolder" ? "exact_url" : scope;
}

export const MOZ_SUBFOLDER_UNSUPPORTED_MESSAGE =
  "This data source doesn't support subfolder searches. Choose Exact URL, Domain, or Subdomains, or switch sources in Backlinks settings.";
