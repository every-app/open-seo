import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  PageFrame,
  ResultPreview,
  PageHead,
  usePageShortcuts,
} from "@/client/components/optic";
import { GoogleGlyph } from "@/client/features/gsc/GoogleGlyph";
import {
  effectiveSearchScope,
  isDefaultOpportunityPositionRange,
  resolveOpportunityPositionRange,
  SEARCH_PERFORMANCE_DEFAULT_PAGE_SIZE,
  SEARCH_PERFORMANCE_TABS,
  searchSupportsPosition,
  searchSupportsQueries,
  type OpportunityPositionRange,
  type SearchPerformanceSearch,
  type SearchPerformanceTab,
} from "@/types/schemas/search-performance";
import { useExportSearchPerformance } from "./actions";
import { ConnectSearchConsole } from "./Connect";
import { DetailDrawer } from "./DetailDrawer";
import { Performance } from "./Performance";
import { formatPeriod } from "./chartMath";
import { Results } from "./Results";
import { filterCount, RANGE_LABELS, ScopeBar } from "./ScopeBar";
import {
  buildFilterInput,
  useSearchPerformanceQueries,
  type DetailSelection,
} from "./searchPerformanceQueries";
import { LoadingPanels, NoData, ReportError } from "./States";
import { OpportunityDock } from "./OpportunityDock";
import { WhatMoved } from "./WhatMoved";

/** "acme.com" for "sc-domain:acme.com" or "https://www.acme.com/", or a
 *  formatted platform label such as "YouTube · @handle". */
function propertyLabel(property: string) {
  return property
    .replace(/^sc-domain:/, "")
    .replace(/^sc-creator-profile:/, "")
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");
}

function PropertyLink({
  projectId,
  property,
  title,
}: {
  projectId: string;
  property: string;
  title: string | null;
}) {
  return (
    <Link
      className="o-btn o-btn-quiet o-sm sp-property"
      to="/p/$projectId/settings/integrations"
      params={{ projectId }}
      title={`${title ?? property}: change the Search Console property`}
    >
      <GoogleGlyph className="sp-glyph" />
      <span className="sp-property-name">{propertyLabel(property)}</span>
      <span className="sp-property-change">Change</span>
    </Link>
  );
}

/**
 * GSC Insights in the Optic finish: the four numbers against the previous
 * period and their daily chart, what moved, then where to act (Opportunities)
 * and the full Queries and Pages tables. The date range, scope and filters
 * stick in a glass bar above it all; a row opens its own numbers in a drawer.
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
  const type = search.type ?? "web";
  const scope = effectiveSearchScope(type, search.scope);
  const hasQueries = searchSupportsQueries(type, scope);
  const showPosition = searchSupportsPosition(type, scope);
  const isGenerativeAi = scope === "generativeAi";
  const tab: SearchPerformanceTab = hasQueries
    ? (search.tab ?? "striking")
    : "pages";
  const page = search.page ?? 1;
  const pageSize = search.size ?? SEARCH_PERFORMANCE_DEFAULT_PAGE_SIZE;
  const { range, device, country, brand } = search;
  const { pageText, pageMatch, queryText, queryMatch } = search;
  const { minPos, maxPos } = search;
  const filterInput = useMemo(
    () =>
      buildFilterInput({
        type,
        scope,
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
      scope,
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
  const positionRange = useMemo(
    () =>
      resolveOpportunityPositionRange({
        minPosition: minPos,
        maxPosition: maxPos,
      }),
    [minPos, maxPos],
  );
  const filtered = filterCount(search) > 0;
  // The query or page whose details are open in the drawer.
  const [detail, setDetail] = useState<DetailSelection | null>(null);
  // Selected opportunities, by query.
  const [picked, setPicked] = useState<Set<string>>(() => new Set());

  // A selection belongs to the list it was made in.
  useEffect(() => {
    setPicked(new Set());
  }, [filterInput, positionRange]);

  // Views without queries can't load a query detail drawer.
  useEffect(() => {
    if (!hasQueries && detail?.dimension === "query") {
      setDetail(null);
    }
  }, [hasQueries, detail]);

  usePageShortcuts({
    f: () =>
      document
        .querySelector<HTMLButtonElement>(".sp-scope [data-filter-trigger]")
        ?.click(),
  });

  const dimension = tab === "pages" ? "page" : "query";
  const {
    connectionQuery,
    reportQuery,
    connected,
    notConnected,
    opportunitiesQuery,
    firstRows,
    tableQuery,
  } = useSearchPerformanceQueries({
    projectId,
    filterInput,
    positionRange,
    hasQueries,
    tab,
    dimension,
    page,
    pageSize,
  });
  const stale = reportQuery.isPlaceholderData;

  const opportunitiesData = opportunitiesQuery.data?.connected
    ? opportunitiesQuery.data
    : null;
  const opportunities = opportunitiesData?.rows ?? [];
  const { exporting, exportTable } = useExportSearchPerformance({
    projectId,
    tab,
    dimension,
    filterInput,
    connected,
    stale,
    opportunities,
    opportunitiesReady:
      !opportunitiesQuery.isPending && Boolean(opportunitiesData),
    showPosition,
    isGenerativeAi,
  });

  const handlePositionRange = (next: OpportunityPositionRange) => {
    const resolved = resolveOpportunityPositionRange(next);
    const isDefault = isDefaultOpportunityPositionRange(resolved);
    onSearchChange({
      page: undefined,
      minPos: isDefault ? undefined : resolved.minPosition,
      maxPos: isDefault ? undefined : resolved.maxPosition,
    });
  };

  const resetPositionRange = () =>
    onSearchChange({
      page: undefined,
      minPos: undefined,
      maxPos: undefined,
    });

  const clearFilters = () =>
    onSearchChange({
      page: undefined,
      tab: hasQueries ? search.tab : undefined,
      type: undefined,
      scope: undefined,
      pageText: undefined,
      pageMatch: undefined,
      queryText: undefined,
      queryMatch: undefined,
      country: undefined,
      device: undefined,
      brand: undefined,
    });

  const property = notConnected
    ? null
    : (connectionQuery.data?.property ?? null);
  const propertyTitle = connectionQuery.data?.propertyDetail ?? property;

  const preview = firstRows.length ? (
    <ResultPreview
      label={tab === "pages" ? "Page" : "Query"}
      metric="Clicks"
      rows={firstRows}
      pending={reportQuery.isPending}
    />
  ) : null;
  return (
    <div className="o-area-search-performance sp-root">
      <PageFrame
        head={
          <PageHead
            title="GSC Insights"
            description="How people find this site on Google: clicks, impressions and rankings from Search Console."
            actions={
              property ? (
                <PropertyLink
                  projectId={projectId}
                  property={property}
                  title={propertyTitle}
                />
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
        {!notConnected && reportQuery.isError ? (
          <ReportError
            error={reportQuery.error}
            retrying={reportQuery.isFetching}
            onRetry={() => void reportQuery.refetch()}
            inline={!!connected || firstRows.length > 0}
          />
        ) : null}
        {notConnected ? (
          <ConnectSearchConsole projectId={projectId} />
        ) : reportQuery.isPending ? (
          <LoadingPanels
            tab={tab}
            hasQueries={hasQueries}
            showPosition={showPosition}
            preview={preview}
          />
        ) : preview ? (
          preview
        ) : connected ? (
          <>
            {connected.totals.impressions === 0 &&
            connected.prevTotals.impressions === 0 ? (
              <NoData
                period={formatPeriod(
                  connected.range.startDate,
                  connected.range.endDate,
                )}
                filtered={filtered}
                isGenerativeAi={isGenerativeAi}
                onClearFilters={clearFilters}
                onShowAll={
                  isGenerativeAi
                    ? () =>
                        onSearchChange({
                          scope: undefined,
                          tab: undefined,
                          page: undefined,
                        })
                    : undefined
                }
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
                    // A view without position drops that metric.
                    key={showPosition ? "pos" : "no-pos"}
                    totals={connected.totals}
                    prevTotals={connected.prevTotals}
                    trend={connected.trend}
                    prevTrend={connected.prevTrend}
                    showPosition={showPosition}
                  />
                </section>
                <WhatMoved
                  projectId={projectId}
                  filterInput={filterInput}
                  hasQueries={hasQueries}
                  showPosition={showPosition}
                  comparedWith={formatPeriod(
                    connected.range.prevStartDate,
                    connected.range.prevEndDate,
                  )}
                  current={detail}
                  onOpen={setDetail}
                />
                <Results
                  stale={stale}
                  hasQueries={hasQueries}
                  showPosition={showPosition}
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
                  opportunitiesQuery={opportunitiesQuery}
                  positionRange={positionRange}
                  onPositionRange={handlePositionRange}
                  onResetPositionRange={resetPositionRange}
                  tableQuery={tableQuery}
                  filtered={filtered}
                  onClearFilters={clearFilters}
                  selected={picked}
                  onSelectedChange={setPicked}
                  current={detail}
                  onOpen={setDetail}
                  onExport={(format) => void exportTable(format)}
                  exporting={exporting}
                />
              </>
            )}
          </>
        ) : null}
      </PageFrame>
      <DetailDrawer
        projectId={projectId}
        selection={detail}
        filterInput={filterInput}
        hasQueries={hasQueries}
        showPosition={showPosition}
        periodLabel={`Last ${RANGE_LABELS[search.range ?? "last_28_days"]}`}
        onClose={() => setDetail(null)}
      />
    </div>
  );
}
