import { useMemo, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { MagnifyingGlassMinusIcon } from "@phosphor-icons/react";
import {
  Btn,
  cssVars,
  DataGrid,
  fmtInt,
  Panel,
  SectionMessage,
  Seg,
  Spinner,
  type GridColumn,
  type GridSort,
} from "@/client/components/optic";
import { FilterBox } from "@/client/components/GridParts";
import { QueryError } from "@/client/components/QueryState";
import type { AnalyticsTabProps } from "@/client/features/analytics/AnalyticsPage";
import { AnalyticsConnectionLost } from "@/client/features/analytics/AnalyticsParts";
import {
  analyticsErrorMessage,
  breakdownOptions,
  formatDuration,
  formatPercent,
} from "@/client/features/analytics/analyticsQueries";
import { formatCount } from "@/client/features/search-performance/SearchPerformanceColumns";
import {
  nextSort,
  OpenPager,
  sortRows,
} from "@/client/features/search-performance/tableParts";
import { GhostRows } from "@/client/features/settings/optic/layout";
import type { getUmamiBreakdownTable } from "@/serverFunctions/umamiAnalytics";
import {
  UMAMI_DEFAULT_PAGE_SIZE,
  UMAMI_PAGE_SIZES,
  type UmamiBreakdownType,
} from "@/types/schemas/umami";

type BreakdownRow = Extract<
  Awaited<ReturnType<typeof getUmamiBreakdownTable>>,
  { connected: true }
>["rows"][number];

type View = { value: UmamiBreakdownType; label: string; column: string };

export const PAGE_VIEWS: View[] = [
  { value: "path", label: "Pages", column: "Page" },
  { value: "entry", label: "Entry pages", column: "Entry page" },
  { value: "exit", label: "Exit pages", column: "Exit page" },
  { value: "title", label: "Titles", column: "Title" },
];

export const AUDIENCE_VIEWS: View[] = [
  { value: "country", label: "Country", column: "Country" },
  { value: "region", label: "Region", column: "Region" },
  { value: "city", label: "City", column: "City" },
  { value: "device", label: "Device", column: "Device" },
  { value: "browser", label: "Browser", column: "Browser" },
  { value: "os", label: "OS", column: "Operating system" },
  { value: "language", label: "Language", column: "Language" },
  { value: "screen", label: "Screen", column: "Screen size" },
];

const count = (value: number | null) =>
  value === null ? "—" : formatCount(value);

const SORT_VALUES: Record<string, (row: BreakdownRow) => number | null> = {
  count: (row) => row.count ?? null,
  visitors: (row) => row.visitors ?? null,
  visits: (row) => row.visits ?? null,
  pageviews: (row) => row.pageviews ?? null,
  bounceRate: (row) => row.bounceRate ?? null,
  avgVisitSeconds: (row) => row.avgVisitSeconds ?? null,
};

/** Columns for Umami rows: expanded rows carry visitors, visits, views,
 *  bounce rate and time; rows from instances older than Umami 3 only a
 *  count. A share bar sits under the first number. */
function breakdownColumns(
  label: string,
  basic: boolean,
  max: number,
): GridColumn<BreakdownRow>[] {
  const share = (value: number | null) => (
    <span
      className="fk-an-share"
      style={cssVars({
        "--share": `${Math.min(100, ((value ?? 0) / max) * 100)}%`,
      })}
    >
      {count(value)}
    </span>
  );
  const name: GridColumn<BreakdownRow> = {
    id: "name",
    header: label,
    width: "minmax(180px, 1fr)",
    cell: (row) => <span title={row.name}>{row.name || "(none)"}</span>,
  };
  if (basic) {
    return [
      name,
      {
        id: "count",
        header: "Count",
        width: "140px",
        align: "end",
        sortable: true,
        cell: (row) => share(row.count),
      },
    ];
  }
  return [
    name,
    {
      id: "visitors",
      header: "Visitors",
      width: "140px",
      align: "end",
      sortable: true,
      cell: (row) => share(row.visitors),
    },
    {
      id: "visits",
      header: "Visits",
      width: "96px",
      align: "end",
      sortable: true,
      cell: (row) => count(row.visits),
    },
    {
      id: "pageviews",
      header: "Views",
      width: "96px",
      align: "end",
      sortable: true,
      hideBelow: 560,
      cell: (row) => count(row.pageviews),
    },
    {
      id: "bounceRate",
      header: "Bounce",
      width: "96px",
      align: "end",
      sortable: true,
      hideBelow: 640,
      cell: (row) => formatPercent(row.bounceRate),
    },
    {
      id: "avgVisitSeconds",
      header: "Avg. visit",
      width: "104px",
      align: "end",
      sortable: true,
      hideBelow: 720,
      cell: (row) => formatDuration(row.avgVisitSeconds),
    },
  ];
}

/**
 * One Umami breakdown per sub-view (pages, entry and exit pages, titles; or
 * country, region, city, device...), with search and paging. Umami ranks the
 * rows; sorting reorders the rows on the current page.
 */
export function BreakdownTab({
  projectId,
  dates,
  channel,
  search,
  onSearchChange,
  views,
  switcher,
}: AnalyticsTabProps & {
  views: View[];
  /** Takes the place of the panel's own view switch or title. */
  switcher?: ReactNode;
}) {
  const view = views.find((item) => item.value === search.view) ?? views[0];
  const page = search.page ?? 1;
  const pageSize = search.size ?? UMAMI_DEFAULT_PAGE_SIZE;
  const query = useQuery({
    ...breakdownOptions(projectId, {
      ...dates,
      channel,
      type: view.value,
      search: search.q?.trim().slice(0, 200) || undefined,
      limit: pageSize,
      offset: (page - 1) * pageSize,
    }),
    placeholderData: keepPreviousData,
  });
  const result = query.data;
  const rowCount = result?.connected ? result.rows.length : 0;
  const size = UMAMI_PAGE_SIZES.find((option) => option === pageSize);

  return (
    <Panel className="o-results">
      <header className="o-res-head">
        {switcher ??
          (views.length > 1 ? (
            <Seg
              label="Breakdown"
              value={view.value}
              options={views}
              onChange={(next) =>
                onSearchChange({ view: next, page: undefined, q: undefined })
              }
            />
          ) : (
            <h2 className="o-panel-title">{view.label}</h2>
          ))}
        <span className="o-grow" />
        <FilterBox
          key={`${view.value}-${search.q ?? ""}`}
          initial={search.q ?? ""}
          placeholder={`Filter ${view.label.toLowerCase()}…`}
          onSubmit={(q) =>
            onSearchChange({ q: q || undefined, page: undefined })
          }
        />
      </header>
      {result && !result.connected ? (
        <div className="fk-pad">
          <AnalyticsConnectionLost
            projectId={projectId}
            reason={result.reason}
          />
        </div>
      ) : (
        <>
          {query.isError ? (
            <div className="fk-pad">
              <QueryError
                cause={query.error}
                fallback={analyticsErrorMessage(
                  query.error,
                  "Couldn't load this breakdown from Umami.",
                )}
                onRetry={() => void query.refetch()}
                isRetrying={query.isFetching}
              />
            </div>
          ) : null}
          <BreakdownTable
            label={view.column}
            rows={result?.rows ?? []}
            basic={result?.detail === "basic"}
            isLoading={query.isPending}
            hasError={query.isError}
            isFiltered={Boolean(search.q)}
            onClearFilters={() =>
              onSearchChange({ q: undefined, page: undefined })
            }
          />
          {result?.connected && (page > 1 || result.hasMore) ? (
            <footer className="o-res-foot">
              <span className="o-tnum fk-foot-range">
                {rowCount > 0
                  ? `${fmtInt((page - 1) * pageSize + 1)}–${fmtInt((page - 1) * pageSize + rowCount)}`
                  : `Page ${fmtInt(page)}`}
                {query.isFetching ? (
                  <Spinner size="xs" label="Loading" />
                ) : null}
              </span>
              <div className="o-right">
                {size !== undefined ? (
                  <>
                    <span>Rows</span>
                    <Seg
                      size="sm"
                      label="Rows per page"
                      value={size}
                      onChange={(next) =>
                        onSearchChange({ size: next, page: undefined })
                      }
                      options={UMAMI_PAGE_SIZES.map((option) => ({
                        value: option,
                        label: String(option),
                      }))}
                    />
                  </>
                ) : null}
                <OpenPager
                  page={page}
                  hasNext={result.hasMore}
                  onPage={(next) => onSearchChange({ page: next })}
                />
              </div>
            </footer>
          ) : null}
        </>
      )}
    </Panel>
  );
}

/** A sortable table of Umami rows. */
function BreakdownTable({
  label,
  rows,
  basic,
  isLoading,
  hasError,
  isFiltered,
  onClearFilters,
}: {
  label: string;
  rows: BreakdownRow[];
  basic: boolean;
  isLoading: boolean;
  hasError: boolean;
  isFiltered: boolean;
  onClearFilters: () => void;
}) {
  const [sort, setSort] = useState<GridSort>();
  const max = Math.max(1, ...rows.map((row) => row.visitors ?? row.count ?? 0));
  const columns = useMemo(
    () => breakdownColumns(label, basic, max),
    [label, basic, max],
  );
  const sorted = useMemo(
    () =>
      sort
        ? sortRows(rows, sort, (row, field) => SORT_VALUES[field](row))
        : rows,
    [rows, sort],
  );

  if (isLoading)
    return (
      <div className="fk-pad">
        <GhostRows rows={6} />
      </div>
    );
  if (rows.length === 0) {
    // The error above already says why there is nothing to show.
    if (hasError) return null;
    return isFiltered ? (
      <SectionMessage
        divider
        icon={MagnifyingGlassMinusIcon}
        title="Nothing matches this filter"
        actions={
          <Btn size="sm" onClick={onClearFilters}>
            Clear filters
          </Btn>
        }
      />
    ) : (
      <SectionMessage
        divider
        icon={MagnifyingGlassMinusIcon}
        title="Nothing recorded in this range"
      >
        Umami has no rows for these dates and filters. Try a longer range or All
        traffic.
      </SectionMessage>
    );
  }
  return (
    <DataGrid
      label={label}
      columns={columns}
      rows={sorted}
      getRowId={(row) => row.name}
      sort={sort}
      onSort={(field) =>
        setSort((current) =>
          current ? nextSort(current, field) : { field, dir: "desc" },
        )
      }
    />
  );
}
