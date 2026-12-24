import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Panel, Seg } from "@/client/components/optic";
import { filterCount, ScopeBar } from "../search-performance/ScopeBar";
import { Performance } from "../search-performance/Performance";
import { DimensionTable } from "../search-performance/DimensionTable";
import { useReportFilters } from "../search-performance/reportFilters";
import {
  searchSupportsPosition,
  searchSupportsQueries,
  SEARCH_PERFORMANCE_DEFAULT_PAGE_SIZE,
  type SearchPerformanceSearch,
} from "@/types/schemas/search-performance";
import { embedQuery } from "./embedQuery";
import { ReportState } from "./ReportState";

export function SearchConsoleReport({ token }: { token: string }) {
  const [search, setSearch] = useState<SearchPerformanceSearch>(() =>
    new URLSearchParams(window.location.search).get("scope") === "generativeAi"
      ? { scope: "generativeAi" }
      : {},
  );
  const filters = useReportFilters(search);
  const { searchType, searchScope } = filters;
  const hasQueries = searchSupportsQueries(searchType, searchScope);
  const showPosition = searchSupportsPosition(searchType, searchScope);
  const dimension = hasQueries && search.tab !== "pages" ? "query" : "page";
  const page = search.page ?? 1;
  const pageSize = search.size ?? SEARCH_PERFORMANCE_DEFAULT_PAGE_SIZE;
  const report = useQuery(embedQuery(token, "performance", filters));
  const table = useQuery({
    ...embedQuery(token, "breakdown", {
      ...filters,
      dimension,
      page,
      pageSize,
    }),
    enabled: report.data?.connected === true,
  });
  const data = report.data?.connected ? report.data : undefined;
  const change = (update: Partial<SearchPerformanceSearch>) =>
    setSearch({ ...search, page: undefined, ...update });
  return (
    <div className="o-area-search-performance o-content">
      <ScopeBar
        search={search}
        onSearchChange={change}
        report={data}
        fetching={report.isFetching}
      />
      {!data ? (
        <ReportState
          error={report.isError}
          empty={report.data ? "Search Console isn’t connected" : undefined}
        />
      ) : (
        <>
          <Panel className="sp-summary">
            <Performance
              key={searchScope}
              totals={data.totals}
              prevTotals={data.prevTotals}
              trend={data.trend}
              prevTrend={data.prevTrend}
              showPosition={showPosition}
            />
          </Panel>
          <Panel className="o-results sp-results">
            <header className="o-res-head">
              {hasQueries ? (
                <Seg
                  label="Breakdown"
                  value={dimension}
                  options={[
                    { value: "query" as const, label: "Queries" },
                    { value: "page" as const, label: "Pages" },
                  ]}
                  onChange={(value) =>
                    change({ tab: value === "query" ? "queries" : "pages" })
                  }
                />
              ) : (
                <h3 className="o-panel-title">Pages</h3>
              )}
            </header>
            <DimensionTable
              key={dimension}
              dimension={dimension}
              showPosition={showPosition}
              query={table}
              page={page}
              pageSize={pageSize}
              onPage={(next) => change({ page: next })}
              onPageSize={(size) => change({ size })}
              filtered={filterCount(search) > 0}
              onClearFilters={() =>
                setSearch({
                  scope: search.scope,
                  range: search.range,
                  tab: search.tab,
                  size: search.size,
                })
              }
              current={null}
            />
          </Panel>
        </>
      )}
    </div>
  );
}
