import { z } from "zod";
import { backlinksProviderSchema, MOZ_PAGE_ROWS } from "@/shared/dataProviders";
import {
  backlinksLookupSchema,
  backlinksSearchSchema,
  backlinksStatusSchema,
  type backlinksTabSchema,
} from "@/types/schemas/backlinks";

/* ------------------------------------------------------------------ */
/*  Moz-served backlinks: fixed 50-row pages, forward-only cursors,     */
/*  enum filters, descending sorts (what the Moz list methods offer).   */
/* ------------------------------------------------------------------ */

export const mozLinkFollowSchema = z.enum(["follow", "nofollow"]);
export const mozTopPageStatusSchema = z.enum([
  "200",
  "301",
  "302",
  "4xx",
  "5xx",
]);

// Sort field names double as table column ids on the client; the server maps
// them to Moz sort names. Moz lists sort descending only.
export const mozLinksSortFieldSchema = z.enum([
  "pageAuthority",
  "domainAuthority",
  "spamScore",
]);
export const mozLinkingDomainsSortFieldSchema = z.enum([
  "domainAuthority",
  "spamScore",
]);
export const mozTopPagesSortFieldSchema = z.enum([
  "pageAuthority",
  "linkingDomains",
  "externalLinks",
]);

// Strongest first: Moz can't sort by date, and its extra domains over
// DataForSEO's are mostly low-authority. Links sort by the linking page's
// authority, not its site's: link farms on expired high-authority domains
// would otherwise fill the first page with middling pages.
export const MOZ_BACKLINKS_DEFAULT_SORT = {
  backlinks: "pageAuthority",
  domains: "domainAuthority",
  // Rank top pages by inbound volume, matching the Backlinks view.
  pages: "externalLinks",
} as const satisfies Record<z.infer<typeof backlinksTabSchema>, string>;

export const mozBacklinksOverviewInputSchema = backlinksLookupSchema.extend({
  projectId: z.string().min(1),
});

const mozPageRequestBase = backlinksLookupSchema.extend({
  projectId: z.string().min(1),
  /** Moz's opaque next-page token from the previous page; absent for page 1. */
  cursor: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(MOZ_PAGE_ROWS).default(MOZ_PAGE_ROWS),
});

export const mozLinksPageRequestSchema = mozPageRequestBase.extend({
  sortField: mozLinksSortFieldSchema.default(
    MOZ_BACKLINKS_DEFAULT_SORT.backlinks,
  ),
  follow: mozLinkFollowSchema.optional(),
  status: backlinksStatusSchema.default("live"),
});

export const mozLinkingDomainsPageRequestSchema = mozPageRequestBase.extend({
  sortField: mozLinkingDomainsSortFieldSchema.default(
    MOZ_BACKLINKS_DEFAULT_SORT.domains,
  ),
  follow: mozLinkFollowSchema.optional(),
});

export const mozTopPagesPageRequestSchema = mozPageRequestBase.extend({
  sortField: mozTopPagesSortFieldSchema.default(
    MOZ_BACKLINKS_DEFAULT_SORT.pages,
  ),
  status: mozTopPageStatusSchema.optional(),
});

// Explicit URLs override the project preference.
export const backlinksPageSearchSchema = backlinksSearchSchema.extend({
  provider: backlinksProviderSchema.optional().catch(undefined),
  // Moz links only: live (the default), lost, or all.
  status: backlinksStatusSchema.optional().catch(undefined),
});

export type MozLinkFollow = z.infer<typeof mozLinkFollowSchema>;
export type MozLinkStatus = z.infer<typeof backlinksStatusSchema>;
export type MozTopPageStatus = z.infer<typeof mozTopPageStatusSchema>;
export type MozLinksSortField = z.infer<typeof mozLinksSortFieldSchema>;
export type MozLinkingDomainsSortField = z.infer<
  typeof mozLinkingDomainsSortFieldSchema
>;
export type MozTopPagesSortField = z.infer<typeof mozTopPagesSortFieldSchema>;
export type MozLinksPageInput = z.infer<typeof mozLinksPageRequestSchema>;
export type MozLinkingDomainsPageInput = z.infer<
  typeof mozLinkingDomainsPageRequestSchema
>;
export type MozTopPagesPageInput = z.infer<typeof mozTopPagesPageRequestSchema>;
