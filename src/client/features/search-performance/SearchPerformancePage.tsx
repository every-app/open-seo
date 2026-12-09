import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import {
  PageFrame,
  PageHead,
  usePageShortcuts,
} from "@/client/components/optic";
import { GoogleGlyph } from "@/client/features/gsc/GoogleGlyph";
import { googleConnectionOptions } from "@/client/features/integrations/googleProviders";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { exportSearchPerformanceTable } from "@/serverFunctions/searchPerformance";
import {
  SEARCH_PERFORMANCE_DEFAULT_PAGE_SIZE,
  SEARCH_PERFORMANCE_TABS,
  type SearchPerformanceSearch,
  type SearchPerformanceTab,
} from "@/types/schemas/search-performance";
import {
  exportDimension,
  exportOpportunities,
  type ExportFormat,
} from "./actions";
import { ConnectSearchConsole } from "./Connect";
import { DetailDrawer } from "./DetailDrawer";
import { Performance } from "./Performance";
import { formatPeriod } from "./chartMath";
import { Results } from "./Results";
import { filterCount, RANGE_LABELS, ScopeBar } from "./ScopeBar";
import {
  reportQueryOptions,
  tableQueryOptions,
  type DetailSelection,
  type FilterInput,
} from "./searchPerformanceQueries";
import { LoadingPanels, NoData, ReportError } from "./States";
import { OpportunityDock } from "./OpportunityDock";
import { WhatMoved } from "./WhatMoved";

function buildFilterInput(search: SearchPerformanceSearch): FilterInput {
  const type = search.type ?? "web";
  const isWeb = type === "web";
  // Google rejects a device filter on Discover, so ignore one left in the URL.
  const device = type === "discover" ? undefined : search.device;
  // Only web queries are split, and never under a query filter.
  const brand = isWeb && !search.queryText ? search.brand : undefined;
  return {
    searchType: type,
    dateRange: search.range ?? "last_28_days",
    ...(device ? { device } : {}),
    ...(search.country ? { country: search.country } : {}),
    ...(brand ? { brand } : {}),
    ...(search.pageText
      ? {
          pageFilter: {
            operator: search.pageMatch ?? "contains",
            expression: search.pageText,
          },
        }
      : {}),
    ...(search.queryText && isWeb
      ? {
          queryFilter: {
            operator: search.queryMatch ?? "contains",
            expression: search.queryText,
          },
        }
      : {}),
  };
}

/** "acme.com" for "sc-domain:acme.com" or "https://www.acme.com/". */
function propertyLabel(property: string) {
  return property
    .replace(/^sc-domain:/, "")
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");
}

/**
 * GSC Insights in the Optic finish: the four numbers against the previous
 * period and their daily chart, what moved, then where to act (Opportunities)
 * and the full Queries and Pages tables. The date range and filters stick in
 * a glass bar above it all; a row opens its own numbers in a drawer.
 */
export function SearchPerformancePage({
  projectId,
  search,
  onSearchChange,
}: {
  projectId: string;
  search: SearchPerformanceSearch;
  onSearchChange: (update: Partial<SearchPerformanceSearch>) => void;
}) {
  const queryClient = useQueryClient();
  const isWeb = (search.type ?? "web") === "web";
  const tab: SearchPerformanceTab = isWeb
    ? (search.tab ?? "striking")
    : "pages";
  const page = search.page ?? 1;
  const pageSize = search.size ?? SEARCH_PERFORMANCE_DEFAULT_PAGE_SIZE;
  const { type, range, device, country, brand } = search;
  const { pageText, pageMatch, queryText, queryMatch } = search;
  const filterInput = useMemo(
    () =>
      buildFilterInput({
        type,
        range,
        device,
        country,
        brand,
        pageText,
        pageMatch,
        queryText,
        queryMatch,
      }),
    [
      type,
      range,
      device,
      country,
      brand,
      pageText,
      pageMatch,
      queryText,
      queryMatch,
    ],
  );
  const filtered = filterCount(search) > 0;
  const [exporting, setExporting] = useState(false);
  // The query or page whose details are open in the drawer.
  const [detail, setDetail] = useState<DetailSelection | null>(null);
  // Selected opportunities, by query.
  const [picked, setPicked] = useState<Set<string>>(() => new Set());

  // A selection belongs to the list it was made in.
  useEffect(() => {
    setPicked(new Set());
  }, [filterInput]);

  usePageShortcuts({
    f: () =>
      document
        .querySelector<HTMLButtonElement>(".sp-scope [data-filter-trigger]")
        ?.click(),
  });

  const connectionQuery = useQuery(googleConnectionOptions("gsc", projectId));
  const reportQuery = useQuery({
    ...reportQueryOptions(projectId, filterInput),
    placeholderData: keepPreviousData,
  });
  const report = reportQuery.data;
  const connected = report?.connected ? report : undefined;
  const stale = reportQuery.isPlaceholderData;

  const dimension = tab === "pages" ? "page" : "query";
  const tableQuery = useQuery({
    ...tableQueryOptions(projectId, dimension, page, pageSize, filterInput),
    enabled: Boolean(connected) && tab !== "striking",
    // Hold the current rows while paging or filtering, but not across a tab
    // or project change: Query rows must not render under the Pages header.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === projectId &&
      previousQuery.queryKey[2] === dimension
        ? previous
        : undefined,
  });

  // Warm the Queries tab (first page) as soon as the report connects so the
  // tab opens instantly. Free first-party GSC data.
  useEffect(() => {
    if (!connected || !isWeb) return;
    void queryClient.prefetchQuery(
      tableQueryOptions(
        projectId,
        "query",
        1,
        SEARCH_PERFORMANCE_DEFAULT_PAGE_SIZE,
        filterInput,
      ),
    );
  }, [connected, isWeb, projectId, filterInput, queryClient]);

  // Not connected shows as soon as either check says so, without waiting
  // for the report to fail its way there.
  const notConnected = report
    ? !report.connected
    : reportQuery.isPending && connectionQuery.data?.connected === false;

  const handleExport = async (format: ExportFormat) => {
    if (!connected || stale || exporting) return;
    setExporting(true);
    try {
      if (tab === "striking") {
        await exportOpportunities(connected, format);
        return;
      }
      const data = await exportSearchPerformanceTable({
        data: { projectId, dimension, ...filterInput },
      });
      await exportDimension(
        dimension,
        data.rows,
        connected.range,
        format,
        isWeb,
      );
    } catch (error) {
      toast.error(getStandardErrorMessage(error, "Export failed"));
    } finally {
      setExporting(false);
    }
  };

  const clearFilters = () =>
    onSearchChange({
      page: undefined,
      tab: isWeb ? search.tab : undefined,
      type: undefined,
      pageText: undefined,
      pageMatch: undefined,
      queryText: undefined,
      queryMatch: undefined,
      country: undefined,
      device: undefined,
      brand: undefined,
    });

  const property =
    connected && connectionQuery.data?.property
      ? connectionQuery.data.property
      : null;
  const opportunities = connected?.strikingDistance ?? [];

  return (
    <div className="o-area-search-performance sp-root">
      <PageFrame
        head={
          <PageHead
            title="GSC Insights"
            description="How people find this site on Google: clicks, impressions and rankings from Search Console."
            actions={
              property ? (
                <Link
                  className="o-btn o-btn-quiet o-sm sp-property"
                  to="/p/$projectId/settings/integrations"
                  params={{ projectId }}
                  title={`${property}: change the Search Console property`}
                >
                  <GoogleGlyph className="sp-glyph" />
                  <span className="sp-property-name">
                    {propertyLabel(property)}
                  </span>
                  <span className="sp-property-change">Change</span>
                </Link>
              ) : null
            }
          />
        }
        band={
          notConnected ? undefined : (
            <ScopeBar
              search={search}
              report={connected}
              fetching={reportQuery.isFetching && !reportQuery.isPending}
              onSearchChange={onSearchChange}
            />
          )
        }
        dock={
          tab === "striking" && opportunities.length > 0 ? (
            <OpportunityDock
              projectId={projectId}
              opportunities={opportunities}
              picked={picked}
              onPickedChange={setPicked}
            />
          ) : null
        }
      >
        {notConnected ? (
          <ConnectSearchConsole projectId={projectId} />
        ) : reportQuery.isPending ? (
          <LoadingPanels isWeb={isWeb} />
        ) : !connected ? (
          <ReportError
            error={reportQuery.error}
            retrying={reportQuery.isFetching}
            onRetry={() => void reportQuery.refetch()}
            inline={false}
          />
        ) : (
          <>
            {reportQuery.isError ? (
              <ReportError
                error={reportQuery.error}
                retrying={reportQuery.isFetching}
                onRetry={() => void reportQuery.refetch()}
                inline
              />
            ) : null}
            {connected.totals.impressions === 0 &&
            connected.prevTotals.impressions === 0 ? (
              <NoData
                period={formatPeriod(
                  connected.range.startDate,
                  connected.range.endDate,
                )}
                filtered={filtered}
                onClearFilters={clearFilters}
                onWiden={
                  search.range === "last_3_months"
                    ? undefined
                    : () =>
                        onSearchChange({
                          range: "last_3_months",
                          page: undefined,
                        })
                }
              />
            ) : (
              <>
                <section
                  className="o-panel o-thick o-cast sp-summary"
                  aria-label="Performance"
                  data-stale={stale ? "" : undefined}
                >
                  <Performance
                    // A search type without position drops that metric.
                    key={isWeb ? "web" : "pages"}
                    totals={connected.totals}
                    prevTotals={connected.prevTotals}
                    trend={connected.trend}
                    prevTrend={connected.prevTrend}
                    showPosition={isWeb}
                  />
                </section>
                <WhatMoved
                  projectId={projectId}
                  filterInput={filterInput}
                  isWeb={isWeb}
                  comparedWith={formatPeriod(
                    connected.range.prevStartDate,
                    connected.range.prevEndDate,
                  )}
                  current={detail}
                  onOpen={setDetail}
                />
                <Results
                  report={connected}
                  stale={stale}
                  isWeb={isWeb}
                  tab={tab}
                  onTab={(next) => {
                    const valid = SEARCH_PERFORMANCE_TABS.find(
                      (t) => t === next,
                    );
                    if (valid) onSearchChange({ tab: valid, page: undefined });
                  }}
                  page={page}
                  pageSize={pageSize}
                  onPage={(next) => onSearchChange({ page: next })}
                  onPageSize={(size) =>
                    onSearchChange({ page: undefined, size })
                  }
                  tableQuery={tableQuery}
                  filtered={filtered}
                  onClearFilters={clearFilters}
                  selected={picked}
                  onSelectedChange={setPicked}
                  current={detail}
                  onOpen={setDetail}
                  onExport={(format) => void handleExport(format)}
                  exporting={exporting}
                />
              </>
            )}
          </>
        )}
      </PageFrame>
      <DetailDrawer
        projectId={projectId}
        selection={detail}
        filterInput={filterInput}
        isWeb={isWeb}
        periodLabel={`Last ${RANGE_LABELS[search.range ?? "last_28_days"]}`}
        onClose={() => setDetail(null)}
      />
    </div>
  );
}
