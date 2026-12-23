import { z } from "zod";
import { errorCodeSchema } from "@/shared/error-codes";
import { MOZ_RESEARCH_SCOPES } from "@/shared/dataProviders";
import {
  backlinksNewLostTrendRowSchema,
  backlinksTrendRowSchema,
} from "@/server/features/backlinks/services/backlinksOverviewSchema";

const nullableNumber = z.number().nullable();

export const mozBacklinksOverviewSchema = z.object({
  provider: z.literal("moz"),
  target: z.string(),
  displayTarget: z.string(),
  scope: z.enum(MOZ_RESEARCH_SCOPES),
  metrics: z.object({
    domainAuthority: nullableNumber,
    pageAuthority: nullableNumber,
    spamScore: nullableNumber,
    /** External inbound links (pages) at the requested scope. */
    externalLinks: nullableNumber,
    nofollowLinks: nullableNumber,
    lostLinks: nullableNumber,
    linkingDomains: nullableNumber,
    nofollowLinkingDomains: nullableNumber,
    lostLinkingDomains: nullableNumber,
    lastCrawled: z.string().nullable(),
    httpCode: nullableNumber,
    title: z.string().nullable(),
  }),
  // Trend rows share the DataForSEO overview's keys so the backlinks charts
  // render either provider's history unchanged.
  historyErrorCode: errorCodeSchema.nullable(),
  trends: z.array(backlinksTrendRowSchema),
  newLostTrends: z.array(backlinksNewLostTrendRowSchema),
  fetchedAt: z.string(),
});

export type MozBacklinksOverviewResult = z.infer<
  typeof mozBacklinksOverviewSchema
>;

const mozLinkRowSchema = z.object({
  sourceUrl: z.string(),
  sourceDomain: z.string(),
  sourcePageAuthority: nullableNumber,
  sourceDomainAuthority: nullableNumber,
  sourceSpamScore: nullableNumber,
  targetUrl: z.string(),
  anchorText: z.string().nullable(),
  firstSeen: z.string().nullable(),
  lastSeen: z.string().nullable(),
  /** Date Moz last saw the link gone; null while it is live. */
  lostAt: z.string().nullable(),
  nofollow: z.boolean(),
  redirect: z.boolean(),
});

const mozLinkingDomainRowSchema = z.object({
  domain: z.string(),
  domainAuthority: nullableNumber,
  spamScore: nullableNumber,
  linkingPages: nullableNumber,
  nofollowPages: nullableNumber,
  redirectPages: nullableNumber,
  lostPages: nullableNumber,
});

const mozTopPageRowSchema = z.object({
  page: z.string(),
  title: z.string().nullable(),
  pageAuthority: nullableNumber,
  linkingDomains: nullableNumber,
  externalLinks: nullableNumber,
  httpCode: nullableNumber,
  lastCrawled: z.string().nullable(),
});

function buildPageResultSchema<T extends z.ZodTypeAny>(rowSchema: T) {
  return z.object({
    rows: z.array(rowSchema),
    /** Cursor for the next page; null when this was the last page. */
    nextCursor: z.string().nullable(),
  });
}

export const mozLinksPageResultSchema = buildPageResultSchema(mozLinkRowSchema);
export const mozLinkingDomainsPageResultSchema = buildPageResultSchema(
  mozLinkingDomainRowSchema,
);
export const mozTopPagesPageResultSchema =
  buildPageResultSchema(mozTopPageRowSchema);

export type MozLinkRow = z.infer<typeof mozLinkRowSchema>;
export type MozLinkingDomainRow = z.infer<typeof mozLinkingDomainRowSchema>;
export type MozTopPageRow = z.infer<typeof mozTopPageRowSchema>;
export type MozLinksPageResult = z.infer<typeof mozLinksPageResultSchema>;
export type MozLinkingDomainsPageResult = z.infer<
  typeof mozLinkingDomainsPageResultSchema
>;
export type MozTopPagesPageResult = z.infer<typeof mozTopPagesPageResultSchema>;
