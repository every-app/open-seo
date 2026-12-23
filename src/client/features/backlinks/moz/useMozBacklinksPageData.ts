import { paidSearchOptions } from "@/client/lib/paidSearchOptions";
import {
  useInfiniteQuery,
  useQueryClient,
  useQuery,
  type InfiniteData,
  type QueryKey,
} from "@tanstack/react-query";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import {
  getMozBacklinksLinks,
  getMozBacklinksOverview,
  getMozLinkingDomains,
  getMozTopPages,
} from "@/serverFunctions/mozBacklinks";
import type { ResearchScope } from "@/shared/researchScope";
import type { BacklinksTab } from "@/types/schemas/backlinks";
import {
  MOZ_BACKLINKS_DEFAULT_SORT,
  mozLinkingDomainsSortFieldSchema,
  mozLinksSortFieldSchema,
  mozTopPagesSortFieldSchema,
  type MozLinkStatus,
} from "@/types/schemas/mozBacklinks";

export type MozBacklinksSearchState = {
  target: string;
  scope: ResearchScope;
  tab: BacklinksTab;
  /** Sort column id for the active tab; Moz sorts descending only. */
  sort?: string;
  /** Links only: live (the default), lost, or all. */
  status?: MozLinkStatus;
  /** Show sites Moz rates as likely spam; hidden by default. */
  includeSpam?: boolean;
  /** Links only: "all" lists every link; the default is one per site. */
  view?: "all";
};

/** The URL param when it is one of this tab's options, else the fallback. */
function pickOption<T extends string>(
  param: string | undefined,
  options: readonly T[],
  fallback: T,
): T {
  return options.find((candidate) => candidate === param) ?? fallback;
}

function errorMessage(error: unknown, fallback: string): string | null {
  if (!error) return null;
  return getStandardErrorMessage(error, fallback);
}

/**
 * One Moz list as an infinite query over its forward-only cursor. The table
 * stays on screen while the same target is re-sorted or filtered.
 */
function useMozList<Page extends { nextCursor: string | null }>({
  queryKey,
  base,
  enabled,
  fetchPage,
}: {
  queryKey: QueryKey;
  base: readonly unknown[];
  enabled: boolean;
  fetchPage: (cursor: string | undefined) => Promise<Page>;
}) {
  const client = useQueryClient();
  const query = useInfiniteQuery({
    queryKey,
    ...paidSearchOptions(enabled),
    staleTime: Infinity,
    placeholderData: (
      previous: InfiniteData<Page, string | undefined> | undefined,
      previousQuery: { queryKey: QueryKey } | undefined,
    ) =>
      base.every((part, index) => previousQuery?.queryKey[index + 1] === part)
        ? previous
        : undefined,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: Page) => last.nextCursor ?? undefined,
    queryFn: ({ pageParam }) => fetchPage(pageParam),
  });
  const retry = () => {
    if (getErrorCode(query.error) === "MOZ_CURSOR_EXPIRED") {
      client.setQueryData<InfiniteData<Page>>(queryKey, (prev) =>
        prev
          ? { pages: prev.pages.slice(0, 1), pageParams: [undefined] }
          : undefined,
      );
    } else if (query.isFetchNextPageError) {
      void query.fetchNextPage({ cancelRefetch: false });
      return;
    }
    void query.refetch({ cancelRefetch: false });
  };
  return { ...query, retry };
}

export function useMozBacklinksPageData({
  projectId,
  searchState,
}: {
  projectId: string;
  searchState: MozBacklinksSearchState;
}) {
  const { target, scope, tab, sort } = searchState;
  const targetReady = Boolean(target);
  const base = [projectId, scope, target] as const;
  const lookup = { projectId, target, scope };

  const overviewQuery = useQuery({
    queryKey: ["mozBacklinksOverview", ...base],
    ...paidSearchOptions(targetReady),
    staleTime: Infinity,
    queryFn: () => getMozBacklinksOverview({ data: lookup }),
  });

  const linksSort = pickOption(
    sort,
    mozLinksSortFieldSchema.options,
    MOZ_BACKLINKS_DEFAULT_SORT.backlinks,
  );
  const linkStatus = searchState.status ?? "live";
  const linksQuery = useMozList({
    queryKey: ["mozBacklinksLinks", ...base, linksSort, linkStatus],
    base,
    enabled: targetReady && tab === "backlinks",
    fetchPage: (cursor) =>
      getMozBacklinksLinks({
        data: {
          ...lookup,
          cursor,
          sortField: linksSort,
          status: linkStatus,
        },
      }),
  });

  const domainsSort = pickOption(
    sort,
    mozLinkingDomainsSortFieldSchema.options,
    MOZ_BACKLINKS_DEFAULT_SORT.domains,
  );
  const domainsQuery = useMozList({
    queryKey: ["mozLinkingDomains", ...base, domainsSort],
    base,
    enabled: targetReady && tab === "domains",
    fetchPage: (cursor) =>
      getMozLinkingDomains({
        data: { ...lookup, cursor, sortField: domainsSort },
      }),
  });

  const pagesSort = pickOption(
    sort,
    mozTopPagesSortFieldSchema.options,
    MOZ_BACKLINKS_DEFAULT_SORT.pages,
  );
  const pagesQuery = useMozList({
    queryKey: ["mozTopPages", ...base, pagesSort],
    base,
    enabled: targetReady && tab === "pages",
    fetchPage: (cursor) =>
      getMozTopPages({ data: { ...lookup, cursor, sortField: pagesSort } }),
  });

  const activeQuery =
    tab === "backlinks"
      ? linksQuery
      : tab === "domains"
        ? domainsQuery
        : pagesQuery;

  // Moz's cursors only go forward and carry no total, so a list grows by a
  // page at a time: "load more" appends the next 50 rows.
  const loadMore = () => {
    if (getErrorCode(activeQuery.error) === "MOZ_CURSOR_EXPIRED") {
      activeQuery.retry();
      return;
    }
    void activeQuery.fetchNextPage({ cancelRefetch: false });
  };

  return {
    overviewQuery,
    overviewErrorMessage: errorMessage(
      overviewQuery.error,
      "Could not load Moz backlinks data.",
    ),
    activeQuery,
    activeErrorMessage: errorMessage(
      activeQuery.error,
      "Could not load this view.",
    ),
    sort: { backlinks: linksSort, domains: domainsSort, pages: pagesSort }[tab],
    linkStatus,
    links: linksQuery.data?.pages.flatMap((page) => page.rows) ?? [],
    domains: domainsQuery.data?.pages.flatMap((page) => page.rows) ?? [],
    pages: pagesQuery.data?.pages.flatMap((page) => page.rows) ?? [],
    loadMore,
  };
}
