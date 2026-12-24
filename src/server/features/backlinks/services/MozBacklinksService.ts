import type { z } from "zod";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { env } from "cloudflare:workers";
import { buildCacheKey } from "@/server/lib/r2-cache";
import { AppError } from "@/server/lib/errors";
import { requireMoz } from "@/server/lib/moz/config";
import { createMozClient } from "@/server/lib/moz/client";
import {
  authorityMetric,
  buildOverview,
  mapLinkingDomainRow,
  mapLinkRow,
  mapTopPageRow,
} from "@/server/features/backlinks/services/mozBacklinksMappers";
import type {
  MozLinkFilter,
  MozLinkingDomainSort,
  MozLinkSort,
  MozTopPageFilter,
  MozTopPageSort,
} from "@/server/lib/moz/backlinks";
import {
  normalizeMozBacklinksTarget,
  type MozBacklinksTarget,
} from "@/server/lib/moz/siteQuery";
import type { BacklinksLookupInput } from "@/types/schemas/backlinks";
import type {
  MozLinkFollow,
  MozLinkingDomainsPageInput,
  MozLinkingDomainsSortField,
  MozLinksPageInput,
  MozLinksSortField,
  MozLinkStatus,
  MozTopPagesPageInput,
  MozTopPagesSortField,
  MozTopPageStatus,
} from "@/types/schemas/mozBacklinks";
import {
  mozBacklinksOverviewSchema,
  mozLinkingDomainsPageResultSchema,
  mozLinksPageResultSchema,
  mozTopPagesPageResultSchema,
  type MozBacklinksOverviewResult,
  type MozLinkingDomainsPageResult,
  type MozLinksPageResult,
  type MozTopPagesPageResult,
} from "@/server/features/backlinks/services/mozBacklinksSchema";

// Limit the lifetime of cached cursors and expire provider data at rest.
const MOZ_BACKLINKS_TTL_SECONDS = 15 * 60;

type MozBacklinksCache = {
  get(key: string): Promise<unknown>;
  set(key: string, data: unknown, ttlSeconds: number): Promise<void>;
  delete(key: string): Promise<void>;
};

const defaultCache: MozBacklinksCache = {
  get: (key) => env.KV.get(key, "json"),
  set: (key, data, expirationTtl) =>
    env.KV.put(key, JSON.stringify(data), { expirationTtl }),
  delete: (key) => env.KV.delete(key),
};

// The page-request schemas carry projectId for the web middleware; the
// service layer is organization-scoped and never reads it.
type MozLinksPageServiceInput = Omit<MozLinksPageInput, "projectId">;
type MozLinkingDomainsPageServiceInput = Omit<
  MozLinkingDomainsPageInput,
  "projectId"
>;
type MozTopPagesPageServiceInput = Omit<MozTopPagesPageInput, "projectId">;

const LINK_SORTS: Record<MozLinksSortField, MozLinkSort> = {
  pageAuthority: "source_page_authority",
  domainAuthority: "source_domain_authority",
  spamScore: "source_spam_score",
};

const LINKING_DOMAIN_SORTS: Record<
  MozLinkingDomainsSortField,
  MozLinkingDomainSort
> = {
  domainAuthority: "source_domain_authority",
  spamScore: "source_spam_score",
};

const TOP_PAGE_SORTS: Record<MozTopPagesSortField, MozTopPageSort> = {
  pageAuthority: "page_authority",
  linkingDomains: "root_domains_to_page",
  externalLinks: "external_pages_to_page",
};

const LINK_STATUS_FILTERS: Record<MozLinkStatus, MozLinkFilter[]> = {
  live: ["not_deleted"],
  lost: ["deleted"],
  all: [],
};

function linkFilters(
  follow: MozLinkFollow | undefined,
  status: MozLinkStatus,
): MozLinkFilter[] {
  // Moz requires `external` whenever other filters are present; the product
  // never lists a site's internal links anyway.
  return [
    "external",
    ...(follow ? [follow] : []),
    ...LINK_STATUS_FILTERS[status],
  ];
}

function topPageFilter(status: MozTopPageStatus | undefined): MozTopPageFilter {
  return status ? `status_${status}` : "all";
}

function createMozBacklinksService(cache: MozBacklinksCache = defaultCache) {
  return {
    async overview(
      input: BacklinksLookupInput,
      customer: BillingCustomerContext,
    ): Promise<MozBacklinksOverviewResult> {
      await requireMoz(customer);
      const target = normalizeMozBacklinksTarget(input.target, {
        scope: input.scope,
      });
      const cacheKey = await buildCacheKey("moz-backlinks:overview:v3", {
        organizationId: customer.organizationId,
        ...target.siteQuery,
      });
      return cachedValue(
        cache,
        cacheKey,
        mozBacklinksOverviewSchema,
        async () => {
          const metricNames = [
            `external_pages_to_${target.level}`,
            `root_domains_to_${target.level}`,
          ];
          const result = await createMozClient(customer).siteOverview({
            siteQuery: target.siteQuery,
            valuesFor: [...metricNames, authorityMetric(target.level)],
            deltasFor: metricNames,
          });
          return buildOverview(target, result, new Date());
        },
        (overview) => overview.historyErrorCode === null,
      );
    },

    async linksPage(
      input: MozLinksPageServiceInput,
      customer: BillingCustomerContext,
    ): Promise<MozPageResult<MozLinksPageResult>> {
      await requireMoz(customer);
      const target = normalizeMozBacklinksTarget(input.target, {
        scope: input.scope,
      });
      const request = {
        siteQuery: target.siteQuery,
        limit: input.limit,
        token: input.cursor,
        sort: LINK_SORTS[input.sortField],
        filters: linkFilters(input.follow, input.status),
        // The links into the whole target at the level the lookup asked for.
        scope: target.level === "root_domain" ? "domain" : target.level,
      } as const;
      return fetchPage(
        cache,
        target,
        {
          prefix: "moz-backlinks:links:v1",
          params: { organizationId: customer.organizationId, ...request },
        },
        mozLinksPageResultSchema,
        async () => {
          const page = await createMozClient(customer).links(request);
          return {
            rows: page.links.map(mapLinkRow),
            nextCursor: page.nextToken,
          };
        },
      );
    },

    async linkingDomainsPage(
      input: MozLinkingDomainsPageServiceInput,
      customer: BillingCustomerContext,
    ): Promise<MozPageResult<MozLinkingDomainsPageResult>> {
      await requireMoz(customer);
      const target = normalizeMozBacklinksTarget(input.target, {
        scope: input.scope,
      });
      const request = {
        siteQuery: target.siteQuery,
        limit: input.limit,
        token: input.cursor,
        sort: LINKING_DOMAIN_SORTS[input.sortField],
        filters: linkFilters(input.follow, "all"),
      } as const;
      return fetchPage(
        cache,
        target,
        {
          prefix: "moz-backlinks:linking-domains:v1",
          params: { organizationId: customer.organizationId, ...request },
        },
        mozLinkingDomainsPageResultSchema,
        async () => {
          const page = await createMozClient(customer).linkingDomains(request);
          return {
            rows: page.linkingDomains.map(mapLinkingDomainRow),
            nextCursor: page.nextToken,
          };
        },
      );
    },

    async topPagesPage(
      input: MozTopPagesPageServiceInput,
      customer: BillingCustomerContext,
    ): Promise<MozPageResult<MozTopPagesPageResult>> {
      await requireMoz(customer);
      const target = normalizeMozBacklinksTarget(input.target, {
        scope: input.scope,
      });
      // Moz lists a site's top pages, never a single page's.
      if (target.scope === "exact_url") {
        throw new AppError(
          "VALIDATION_ERROR",
          "Top pages need Domain or Subdomains scope.",
        );
      }
      const request = {
        siteQuery: target.siteQuery,
        limit: input.limit,
        token: input.cursor,
        sort: TOP_PAGE_SORTS[input.sortField],
        filter: topPageFilter(input.status),
      } as const;
      return fetchPage(
        cache,
        target,
        {
          prefix: "moz-backlinks:top-pages:v1",
          params: { organizationId: customer.organizationId, ...request },
        },
        mozTopPagesPageResultSchema,
        async () => {
          const page = await createMozClient(customer).topPages(request);
          return {
            rows: page.pages.map(mapTopPageRow),
            nextCursor: page.nextToken,
          };
        },
      );
    },
  } as const;
}

type MozPage<Row> = {
  rows: Row[];
  nextCursor: string | null;
};

/** A cached page plus the target it was resolved for (never cached). */
type MozPageResult<Page> = Page &
  Pick<MozBacklinksTarget, "scope" | "displayTarget">;

/** The short-lived cache in front of every paid Moz lookup. */
async function cachedValue<T>(
  cache: MozBacklinksCache,
  cacheKey: string,
  schema: z.ZodType<T>,
  load: () => Promise<T>,
  shouldCache?: (value: T) => boolean,
): Promise<T> {
  const cached = schema.safeParse(await cache.get(cacheKey));
  if (cached.success) return cached.data;
  const fresh = schema.safeParse(await load());
  if (!fresh.success) {
    throw new AppError("INTERNAL_ERROR", "Invalid backlink data.");
  }
  const value = fresh.data;
  if (shouldCache && !shouldCache(value)) return value;
  // A failed write is logged, never surfaced: the user already paid for it.
  await cache
    .set(cacheKey, value, MOZ_BACKLINKS_TTL_SECONDS)
    .catch((error: unknown) => {
      console.error("moz-backlinks.cache-write failed:", error);
    });
  return value;
}

/**
 * A list page. Moz's page tokens expire, and the first page is cached for a
 * short time with the token it carried, so when Moz rejects a token the cached
 * first page is dropped and the client starts the list over.
 */
async function fetchPage<Row>(
  cache: MozBacklinksCache,
  target: MozBacklinksTarget,
  key: { prefix: string; params: Record<string, unknown> & { token?: string } },
  schema: z.ZodType<MozPage<Row>>,
  load: () => Promise<MozPage<Row>>,
): Promise<MozPageResult<MozPage<Row>>> {
  const cacheKey = await buildCacheKey(key.prefix, key.params);
  try {
    const page = await cachedValue(cache, cacheKey, schema, load);
    return {
      ...page,
      scope: target.scope,
      displayTarget: target.displayTarget,
    };
  } catch (error) {
    if (error instanceof AppError && error.code === "MOZ_CURSOR_EXPIRED") {
      await cache.delete(
        await buildCacheKey(key.prefix, { ...key.params, token: undefined }),
      );
    }
    throw error;
  }
}

export const MozBacklinksService = createMozBacklinksService();
export { createMozBacklinksService };
