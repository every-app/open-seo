import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { MagnifyingGlassMinusIcon } from "@phosphor-icons/react";
import {
  Btn,
  btnClass,
  DataGrid,
  SectionMessage,
  Seg,
  type GridColumn,
  type GridSort,
} from "@/client/components/optic";
import { FilterBox, GridFoot } from "@/client/components/GridParts";
import { QueryError } from "@/client/components/QueryState";
import type { AnalyticsTabProps } from "@/client/features/analytics/AnalyticsPage";
import { AnalyticsConnectionLost } from "@/client/features/analytics/AnalyticsParts";
import {
  analyticsErrorMessage,
  formatDuration,
  formatPercent,
  organicLandingsOptions,
} from "@/client/features/analytics/analyticsQueries";
import {
  formatCount,
  formatPosition,
} from "@/client/features/search-performance/SearchPerformanceColumns";
import { sortRows } from "@/client/features/search-performance/tableParts";
import { GhostRows, Note } from "@/client/features/settings/optic/layout";
import type { getUmamiOrganicLandings } from "@/serverFunctions/umamiAnalytics";
import { UMAMI_PAGE_SIZES } from "@/types/schemas/umami";

type LandingRow = Extract<
  Awaited<ReturnType<typeof getUmamiOrganicLandings>>,
  { connected: true }
>["rows"][number];

const FILTERS = [
  { value: "all", label: "All pages" },
  { value: "retention", label: "High impressions, poor retention" },
  { value: "unattributed", label: "Visits without Google clicks" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];

const SORT_VALUES: Record<string, (row: LandingRow) => number | null> = {
  visits: (row) => row.visits,
  bounceRate: (row) => row.bounceRate ?? null,
  avgVisitSeconds: (row) => row.avgVisitSeconds ?? null,
  gscClicks: (row) => row.google?.clicks ?? null,
  gscImpressions: (row) => row.google?.impressions ?? null,
  gscPosition: (row) => row.google?.position ?? null,
  bingClicks: (row) => row.bing?.clicks ?? null,
  bingPosition: (row) => row.bing?.position ?? null,
};

const optional = (
  value: number | null | undefined,
  format: (value: number) => string,
) => (value == null ? "—" : format(value));

const COLUMNS: GridColumn<LandingRow>[] = [
  {
    id: "path",
    header: "Landing page",
    width: "minmax(180px, 1fr)",
    cell: (row) => <span title={row.path}>{row.path}</span>,
  },
  {
    id: "flags",
    header: "Flags",
    width: "224px",
    hideBelow: 1180,
    cell: (row) => (
      <span className="flex gap-1">
        {row.highImpressionsPoorRetention ? (
          <span className="o-ws-tag fk-tag-warn">Poor retention</span>
        ) : null}
        {row.visitsWithoutGscClicks ? (
          <span className="o-ws-tag o-ws-tag-accent">No Google clicks</span>
        ) : null}
      </span>
    ),
  },
  {
    id: "visits",
    header: "Visits",
    width: "80px",
    align: "end",
    sortable: true,
    cell: (row) => formatCount(row.visits),
  },
  {
    id: "bounceRate",
    header: "Bounce",
    width: "84px",
    align: "end",
    sortable: true,
    hideBelow: 640,
    cell: (row) => formatPercent(row.bounceRate),
  },
  {
    id: "avgVisitSeconds",
    header: "Avg. visit",
    width: "96px",
    align: "end",
    sortable: true,
    hideBelow: 980,
    cell: (row) => formatDuration(row.avgVisitSeconds),
  },
  {
    id: "gscClicks",
    header: "GSC clicks",
    width: "100px",
    align: "end",
    sortable: true,
    cell: (row) => optional(row.google?.clicks, formatCount),
  },
  {
    id: "gscImpressions",
    header: "GSC impr.",
    width: "100px",
    align: "end",
    sortable: true,
    hideBelow: 760,
    cell: (row) => optional(row.google?.impressions, formatCount),
  },
  {
    id: "gscPosition",
    header: "GSC pos.",
    width: "92px",
    align: "end",
    sortable: true,
    hideBelow: 860,
    cell: (row) => optional(row.google?.position, formatPosition),
  },
  {
    id: "bingClicks",
    header: "Bing clicks",
    width: "104px",
    align: "end",
    sortable: true,
    hideBelow: 560,
    cell: (row) => optional(row.bing?.clicks, formatCount),
  },
  {
    id: "bingPosition",
    header: "Bing pos.",
    width: "92px",
    align: "end",
    sortable: true,
    hideBelow: 920,
    cell: (row) => optional(row.bing?.position, formatPosition),
  },
];

const ENGINE_NOTES = {
  not_connected: "isn't connected to this project",
  reconnect: "needs to be reconnected",
} as const;

/** Organic landing pages with Search Console and Bing numbers, filterable to
 *  the pages that need attention. */
export function OrganicLandingsTable({ projectId, dates }: AnalyticsTabProps) {
  const query = useQuery(organicLandingsOptions(projectId, dates));
  const [filter, setFilter] = useState<Filter>("all");
  const [text, setText] = useState("");
  const [sort, setSort] = useState<GridSort>();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const result = query.data;
  const rows = useMemo(() => {
    if (!result?.connected) return [];
    const matching = result.rows.filter(
      (row) =>
        (filter === "all" ||
          (filter === "retention" && row.highImpressionsPoorRetention) ||
          (filter === "unattributed" && row.visitsWithoutGscClicks)) &&
        (!text || row.path.toLowerCase().includes(text.toLowerCase())),
    );
    return sort
      ? sortRows(matching, sort, (row, field) => SORT_VALUES[field](row))
      : matching;
  }, [result, filter, text, sort]);

  if (result && !result.connected) {
    return (
      <div className="fk-pad">
        <AnalyticsConnectionLost projectId={projectId} reason={result.reason} />
      </div>
    );
  }
  const notes = result
    ? [
        result.searchConsole !== "connected"
          ? `Search Console ${ENGINE_NOTES[result.searchConsole]}`
          : null,
        result.bing !== "connected"
          ? `Bing Webmaster Tools ${ENGINE_NOTES[result.bing]}`
          : null,
      ].filter(Boolean)
    : [];
  const isFiltered = filter !== "all" || Boolean(text);

  return (
    <>
      {notes.length > 0 || query.isError ? (
        <div className="fk-pad">
          {notes.length > 0 ? (
            <Note>
              {notes.join("; ")}, so those columns stay empty. Search Console
              also lags about three days behind Umami.
            </Note>
          ) : null}
          {query.isError ? (
            <QueryError
              cause={query.error}
              fallback={analyticsErrorMessage(
                query.error,
                "Couldn't load organic landing pages.",
              )}
              onRetry={() => void query.refetch()}
              isRetrying={query.isFetching}
            />
          ) : null}
        </div>
      ) : null}
      <div className="fk-tools">
        <Seg
          label="Landing page filter"
          value={filter}
          options={[...FILTERS]}
          onChange={(next) => {
            setFilter(next);
            setPage(1);
          }}
        />
        <span className="o-grow" />
        <FilterBox
          key={text}
          initial={text}
          placeholder="Filter landing pages…"
          onSubmit={(value) => {
            setText(value);
            setPage(1);
          }}
        />
        {result?.connected && filter === "retention" ? (
          <p className="basis-full">
            Pages with at least {result.thresholds.highImpressions} Google
            impressions whose organic visits bounce{" "}
            {formatPercent(result.thresholds.poorRetentionBounceRate)} of the
            time or more: searchers find them but leave after one page.
          </p>
        ) : null}
        {result?.connected && filter === "unattributed" ? (
          <p className="basis-full">
            Pages with organic visits but no Google click: the visits came from
            other engines, or Google hid the query for privacy.
          </p>
        ) : null}
      </div>
      {query.isPending ? (
        <div className="fk-pad">
          <GhostRows rows={6} />
        </div>
      ) : rows.length === 0 ? (
        query.isError ? null : isFiltered ? (
          <SectionMessage
            divider
            icon={MagnifyingGlassMinusIcon}
            title="No landing pages match these filters"
            actions={
              <Btn
                size="sm"
                onClick={() => {
                  setFilter("all");
                  setText("");
                }}
              >
                Clear filters
              </Btn>
            }
          />
        ) : (
          <SectionMessage
            divider
            icon={MagnifyingGlassMinusIcon}
            title="No organic landing pages in this range"
          >
            No search engine referred a visit, and Search Console and Bing
            report no pages for these dates.
          </SectionMessage>
        )
      ) : (
        <>
          <DataGrid
            label="Organic landing pages"
            columns={COLUMNS}
            rows={rows.slice((page - 1) * pageSize, page * pageSize)}
            getRowId={(row) => row.path}
            sort={sort}
            onSort={(field) =>
              setSort((current) =>
                current?.field === field
                  ? { field, dir: current.dir === "asc" ? "desc" : "asc" }
                  : // Positions rank best first.
                    { field, dir: field.endsWith("Position") ? "asc" : "desc" },
              )
            }
            actionsVisible
            actionsWidth="112px"
            rowActions={(row) => (
              <>
                <Link
                  to="/p/$projectId/search-performance"
                  params={{ projectId }}
                  search={{
                    tab: "pages",
                    pageText: row.path,
                    pageMatch: "contains",
                  }}
                  className={btnClass("quiet", "sm")}
                  title="Open this page in GSC Insights"
                >
                  GSC
                </Link>
                <Link
                  to="/p/$projectId/bing"
                  params={{ projectId }}
                  search={{ tab: "pages", q: row.path }}
                  className={btnClass("quiet", "sm")}
                  title="Open this page in Bing Insights"
                >
                  Bing
                </Link>
              </>
            )}
          />
          {rows.length > pageSize ? (
            <GridFoot
              page={page}
              pageSize={pageSize}
              pageSizes={UMAMI_PAGE_SIZES}
              totalCount={rows.length}
              onPage={setPage}
              onPageSize={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          ) : null}
        </>
      )}
    </>
  );
}
