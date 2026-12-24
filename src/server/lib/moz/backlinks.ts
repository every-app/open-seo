import { z } from "zod";
import {
  mozCall,
  mozListRows,
  type MozMetered,
  type MozSiteQuery,
} from "@/server/lib/moz/core";

// ---------------------------------------------------------------------------
// Moz site/link methods used by the backlinks feature. Every fetcher returns
// the shared metered envelope with the rows the response carried, which is
// what Moz charges (quota.lookup lags a day, so it cannot be used instead).
// ---------------------------------------------------------------------------

const count = z.number().nullable().optional();
const text = z.string().nullable().optional();

/**
 * Moz returns the same 52-field object for a page, a subdomain lookup and a
 * root domain, with link counts for all three levels at once. Only the fields
 * the product reads are typed; the rest pass through untouched.
 */
export const mozSiteMetricsSchema = z.looseObject({
  page: z.string(),
  subdomain: z.string(),
  root_domain: z.string(),
  title: text,
  last_crawled: text,
  http_code: count,
  page_authority: count,
  domain_authority: count,
  spam_score: count,
  external_pages_to_page: count,
  external_nofollow_pages_to_page: count,
  deleted_pages_to_page: count,
  root_domains_to_page: count,
  deleted_root_domains_to_page: count,
  nofollow_root_domains_to_page: count,
  external_pages_to_subdomain: count,
  external_nofollow_pages_to_subdomain: count,
  deleted_pages_to_subdomain: count,
  root_domains_to_subdomain: count,
  deleted_root_domains_to_subdomain: count,
  nofollow_root_domains_to_subdomain: count,
  external_pages_to_root_domain: count,
  external_nofollow_pages_to_root_domain: count,
  deleted_pages_to_root_domain: count,
  root_domains_to_root_domain: count,
  deleted_root_domains_to_root_domain: count,
  nofollow_root_domains_to_root_domain: count,
});

export type MozSiteMetrics = z.infer<typeof mozSiteMetricsSchema>;

const mozLinkSchema = z.looseObject({
  source_site_metrics: mozSiteMetricsSchema,
  target_site_metrics: mozSiteMetricsSchema,
  anchor_text: text,
  date_first_seen: text,
  date_last_seen: text,
  /** Empty string while the link is live. */
  date_disappeared: text,
  nofollow: z.boolean().nullable().optional(),
  redirect: z.boolean().nullable().optional(),
});

export type MozLink = z.infer<typeof mozLinkSchema>;

const mozLinkingDomainSchema = z.looseObject({
  site_metrics: mozSiteMetricsSchema,
  targeted_pages: count,
  targeted_nofollow_pages: count,
  targeted_redirect_pages: count,
  targeted_deleted_pages: count,
});

export type MozLinkingDomain = z.infer<typeof mozLinkingDomainSchema>;

const monthlyPoint = z.object({ date: z.string(), value: count });
const monthlyDelta = z.object({ date: z.string(), count: count });

const mozHistoriesSchema = z.looseObject({
  monthly_history_values: z
    .array(
      z.looseObject({
        metric_name: z.string(),
        metric_values: z.array(monthlyPoint),
      }),
    )
    .optional(),
  monthly_history_deltas: z
    .array(
      z.looseObject({
        metric_name: z.string(),
        metric_deltas: z.looseObject({
          gained: z.array(monthlyDelta).optional(),
          lost: z.array(monthlyDelta).optional(),
        }),
      }),
    )
    .optional(),
});

export type MozHistories = z.infer<typeof mozHistoriesSchema>;

/** The next-page token Moz returns; `""` once the list is exhausted. */
const mozOffsetSchema = z.looseObject({ token: text });

export type MozLinkSort =
  | "source_page_authority"
  | "source_domain_authority"
  | "source_spam_score";

// gained_last_60_days / lost_last_60_days answer with a 500 (verified), so
// link recency stays a column rather than a filter.
export type MozLinkFilter =
  | "external"
  | "follow"
  | "nofollow"
  | "deleted"
  | "not_deleted";

/**
 * Which links to the target to list: to the exact page, anywhere on its
 * subdomain, or anywhere on its root domain. Not a per-source dedupe: Moz has
 * none, so one site's links can fill whole pages.
 */
type MozLinkTargetScope = "page" | "subdomain" | "domain";

export type MozLinkingDomainSort =
  | "source_domain_authority"
  | "source_spam_score";

export type MozTopPageSort =
  | "page_authority"
  | "root_domains_to_page"
  | "external_pages_to_page";

export type MozTopPageFilter =
  | "all"
  | "status_200"
  | "status_301"
  | "status_302"
  | "status_4xx"
  | "status_5xx";

export async function fetchMozSiteMetrics(input: {
  siteQuery: MozSiteQuery;
}): Promise<MozMetered<MozSiteMetrics>> {
  const method = "data.site.metrics.fetch";
  const { data: result, billing } = await mozCall(
    method,
    { site_query: input.siteQuery },
    z.looseObject({ site_metrics: mozSiteMetricsSchema }),
    z.object({ site_metrics: z.object({}) }).transform(() => 1),
  );
  return { data: result.site_metrics, billing };
}

export async function fetchMozSiteMetricsHistories(input: {
  siteQuery: MozSiteQuery;
  valuesFor: readonly string[];
  deltasFor: readonly string[];
}): Promise<MozMetered<MozHistories>> {
  const method = "data.site.metrics.histories.fetch";
  const { data: result, billing } = await mozCall(
    method,
    {
      site_query: input.siteQuery,
      ...(input.valuesFor.length > 0
        ? { get_monthly_history_values_for: input.valuesFor }
        : {}),
      ...(input.deltasFor.length > 0
        ? { get_monthly_history_deltas_for: input.deltasFor }
        : {}),
    },
    z.looseObject({ site_metrics_histories: mozHistoriesSchema }),
    z
      .object({
        site_metrics_histories: z.object({
          monthly_history_values: z
            .array(z.unknown())
            .max(input.valuesFor.length)
            .optional(),
          monthly_history_deltas: z
            .array(z.unknown())
            .max(input.deltasFor.length)
            .optional(),
        }),
      })
      .transform(
        ({ site_metrics_histories: history }) =>
          (history.monthly_history_values?.length ?? 0) +
          (history.monthly_history_deltas?.length ?? 0),
      ),
  );
  return { data: result.site_metrics_histories, billing };
}

function offsetParams(input: { limit: number; token?: string }) {
  return {
    limit: input.limit,
    ...(input.token ? { token: input.token } : {}),
  };
}

export async function fetchMozLinks(input: {
  siteQuery: MozSiteQuery;
  limit: number;
  token?: string;
  sort: MozLinkSort;
  filters: readonly MozLinkFilter[];
  scope: MozLinkTargetScope;
}): Promise<MozMetered<{ links: MozLink[]; nextToken: string | null }>> {
  const method = "data.site.link.list";
  const { data: result, billing } = await mozCall(
    method,
    {
      site_query: input.siteQuery,
      options: {
        scope: input.scope,
        sort: input.sort,
        filters: input.filters,
      },
      offset: offsetParams(input),
    },
    z.looseObject({ links: z.array(mozLinkSchema), offset: mozOffsetSchema }),
    mozListRows("links", input.limit),
  );
  return {
    data: { links: result.links, nextToken: result.offset.token || null },
    billing,
  };
}

export async function fetchMozLinkingDomains(input: {
  siteQuery: MozSiteQuery;
  limit: number;
  token?: string;
  sort: MozLinkingDomainSort;
  filters: readonly MozLinkFilter[];
}): Promise<
  MozMetered<{
    linkingDomains: MozLinkingDomain[];
    nextToken: string | null;
  }>
> {
  const method = "data.site.linking-domain.list";
  const { data: result, billing } = await mozCall(
    method,
    {
      site_query: input.siteQuery,
      options: { sort: input.sort, filters: input.filters },
      offset: offsetParams(input),
    },
    z.looseObject({
      linking_domains: z.array(mozLinkingDomainSchema),
      offset: mozOffsetSchema,
    }),
    mozListRows("linking_domains", input.limit),
  );
  return {
    data: {
      linkingDomains: result.linking_domains,
      nextToken: result.offset.token || null,
    },
    billing,
  };
}

export async function fetchMozTopPages(input: {
  siteQuery: MozSiteQuery;
  limit: number;
  token?: string;
  sort: MozTopPageSort;
  filter: MozTopPageFilter;
}): Promise<MozMetered<{ pages: MozSiteMetrics[]; nextToken: string | null }>> {
  const method = "data.site.top-page.list";
  const { data: result, billing } = await mozCall(
    method,
    {
      site_query: input.siteQuery,
      options: { sort: input.sort, filter: input.filter },
      offset: offsetParams(input),
    },
    z.looseObject({
      top_pages: z.array(mozSiteMetricsSchema),
      offset: mozOffsetSchema,
    }),
    mozListRows("top_pages", input.limit),
  );
  return {
    data: { pages: result.top_pages, nextToken: result.offset.token || null },
    billing,
  };
}
