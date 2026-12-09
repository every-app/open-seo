import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { btnClass, Panel, PanelHead, Seg } from "@/client/components/optic";
import { QueryError } from "@/client/components/QueryState";
import { StatTile, StatTiles } from "@/client/components/StatTile";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import { BingAiCitationsTab } from "@/client/features/bing/BingAiCitationsTab";
import { BingBacklinksTab } from "@/client/features/bing/BingBacklinksTab";
import { SearchTrafficChart } from "@/client/features/bing/BingCharts";
import { BingConnectionCard } from "@/client/features/bing/BingConnectionCard";
import {
  BingConnectionLost,
  BingSyncProblemAlert,
} from "@/client/features/bing/BingConnectionNotices";
import { BingCrawlHealthTab } from "@/client/features/bing/BingCrawlHealthTab";
import { BingPerformanceTab } from "@/client/features/bing/BingPerformanceTab";
import {
  bingConnectionOptions,
  bingErrorMessage,
  bingRangeDates,
  bingSummaryOptions,
  formatBingDay,
} from "@/client/features/bing/bingQueries";
import { BingSyncNowButton } from "@/client/features/bing/BingSyncNowButton";
import {
  formatCount,
  formatCtr,
} from "@/client/features/search-performance/SearchPerformanceColumns";
import {
  GhostRows,
  Note,
  WorkspacePage,
} from "@/client/features/settings/optic/layout";
import { formatRelativeTime } from "@/client/lib/relative-time";
import {
  BING_DEFAULT_PAGE_SIZE,
  BING_INSIGHTS_TABS,
  BING_RANGE_DAYS,
  type BingInsightsSearch,
  type BingRange,
} from "@/types/schemas/bing";

const RANGE_LABELS: Record<BingRange, string> = {
  last_7_days: "Last 7 days",
  last_28_days: "Last 28 days",
  last_90_days: "Last 90 days",
  last_6_months: "Last 6 months",
  last_12_months: "Last 12 months",
};
const RANGE_ITEMS = Object.entries(RANGE_LABELS).map(([value, label]) => ({
  value,
  label,
}));

function isRange(value: string): value is BingRange {
  return value in BING_RANGE_DAYS;
}

const TAB_LABELS: Record<(typeof BING_INSIGHTS_TABS)[number], string> = {
  queries: "Queries",
  pages: "Pages",
  striking: "Striking distance",
  crawl: "Crawl health",
  backlinks: "Backlinks",
  ai: "AI citations",
};

/** The first read of the page, in the shape of a panel. */
function LoadingPanel() {
  return (
    <Panel>
      <div className="fk-wait">
        <GhostRows rows={4} label="Loading Bing Insights" />
      </div>
    </Panel>
  );
}

export function BingInsightsPage({
  projectId,
  search,
  onSearchChange,
}: {
  projectId: string;
  search: BingInsightsSearch;
  onSearchChange: (update: Partial<BingInsightsSearch>) => void;
}) {
  const connectionQuery = useQuery(bingConnectionOptions(projectId));
  const connection = connectionQuery.data;

  return (
    <WorkspacePage
      wide
      title="Bing Insights"
      description={
        connection?.connected ? (
          <>
            <span className="break-all">{connection.siteUrl}</span>
            {" · "}
            {connection.lastSyncedAt
              ? `Synced ${formatRelativeTime(connection.lastSyncedAt)}`
              : "Not synced yet"}
          </>
        ) : (
          "Clicks, impressions, crawl health and AI citations from Bing Webmaster Tools."
        )
      }
      actions={
        connection?.connected ? (
          <>
            <Link
              to="/p/$projectId/settings/integrations"
              params={{ projectId }}
              hash="bing-webmaster"
              className={btnClass("quiet", "sm")}
            >
              Manage connection
            </Link>
            {connection.canManage ? (
              <BingSyncNowButton
                projectId={projectId}
                // The note below says why and how to fix it.
                disabled={connection.connectorKeyMissing}
              />
            ) : null}
          </>
        ) : null
      }
    >
      {connection?.connected ? (
        <BingSyncProblemAlert connection={connection} />
      ) : null}

      {connectionQuery.isPending ? (
        <LoadingPanel />
      ) : !connection ? (
        <QueryError
          error={connectionQuery.error}
          fallback="Couldn't check this project's Bing connection."
          onRetry={() => void connectionQuery.refetch()}
          isRetrying={connectionQuery.isFetching}
        />
      ) : !connection.connected ? (
        <div className="fk-connect">
          <BingConnectionCard projectId={projectId} />
        </div>
      ) : (
        <BingInsightsBody
          projectId={projectId}
          canManage={connection.canManage}
          neverSynced={!connection.lastSyncedAt}
          search={search}
          onSearchChange={onSearchChange}
        />
      )}
    </WorkspacePage>
  );
}

function BingInsightsBody({
  projectId,
  canManage,
  neverSynced,
  search,
  onSearchChange,
}: {
  projectId: string;
  canManage: boolean;
  neverSynced: boolean;
  search: BingInsightsSearch;
  onSearchChange: (update: Partial<BingInsightsSearch>) => void;
}) {
  const range = search.range ?? "last_28_days";
  // Crawl days and imported AI days end on their own newest day, which can
  // be newer than the newest traffic day, so those tabs take a length.
  const days = BING_RANGE_DAYS[range];
  const tab = search.tab ?? "queries";
  // Without dates the server reads the last 28 stored days. Its end date (the
  // newest stored day; Bing lags a few days) anchors every other range.
  const anchorQuery = useQuery(bingSummaryOptions(projectId, {}));
  const anchor = anchorQuery.data;
  const dates = anchor?.connected
    ? bingRangeDates(range, anchor.range.endDate)
    : null;
  const summaryQuery = useQuery({
    ...bingSummaryOptions(
      projectId,
      range === "last_28_days" || !dates ? {} : dates,
    ),
    enabled: dates !== null,
    placeholderData: keepPreviousData,
  });
  const summary = summaryQuery.data;

  const failedQuery = anchorQuery.isError
    ? anchorQuery
    : summaryQuery.isError && !summary
      ? summaryQuery
      : null;
  if (failedQuery) {
    return (
      <QueryError
        cause={failedQuery.error}
        fallback={bingErrorMessage(
          failedQuery.error,
          "Couldn't load Bing data.",
        )}
        onRetry={() => void failedQuery.refetch()}
        isRetrying={failedQuery.isFetching}
      />
    );
  }
  // The cached connection said connected, but the project was disconnected
  // since (by another member, say).
  if (anchor?.connected === false || summary?.connected === false) {
    return <BingConnectionLost projectId={projectId} />;
  }
  if (!dates || !summary?.connected) {
    return <LoadingPanel />;
  }

  const firstDay = summary.daily[0]?.date;
  const deltaHint = `vs ${formatBingDay(summary.range.prevStartDate)} – ${formatBingDay(summary.range.prevEndDate)}`;

  return (
    <>
      {neverSynced ? (
        <Note>
          OpenSEO hasn&rsquo;t synced this site yet. The first sync runs within
          a few minutes of connecting
          {canManage ? ", or start it now with Sync now" : ""}.
        </Note>
      ) : firstDay && firstDay > summary.range.startDate ? (
        <Note>
          Bing history in OpenSEO starts on {formatBingDay(firstDay)}. Bing only
          shares about six months, so earlier days fill in as OpenSEO keeps its
          daily snapshots. Comparisons with the previous period appear once
          there is data to compare.
        </Note>
      ) : null}

      <Panel labelledBy="bing-traffic-title">
        <PanelHead
          id="bing-traffic-title"
          title="Search traffic"
          count={`${formatBingDay(summary.range.startDate)} – ${formatBingDay(summary.range.endDate)}`}
          actions={
            <Select
              items={RANGE_ITEMS}
              value={range}
              onValueChange={(value) => {
                if (value !== null && isRange(value)) {
                  onSearchChange({ range: value, page: undefined });
                }
              }}
            >
              <SelectTrigger size="sm" className="w-40" aria-label="Date range">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RANGE_ITEMS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
        <StatTiles>
          <StatTile
            label="Clicks"
            value={formatCount(summary.totals.clicks)}
            delta={{
              current: summary.totals.clicks,
              previous: summary.prevTotals.clicks,
            }}
            hint={deltaHint}
          />
          <StatTile
            label="Impressions"
            value={formatCount(summary.totals.impressions)}
            delta={{
              current: summary.totals.impressions,
              previous: summary.prevTotals.impressions,
            }}
            hint={deltaHint}
          />
          <StatTile
            label="CTR"
            value={formatCtr(summary.totals.ctr)}
            delta={{
              current: summary.totals.ctr,
              previous: summary.prevTotals.ctr,
            }}
            hint={deltaHint}
          />
        </StatTiles>
        <div className="fk-chart">
          {summaryQuery.isPlaceholderData ? (
            <span className="o-ghost" style={{ width: "100%", height: 224 }} />
          ) : summary.daily.length > 0 ? (
            <SearchTrafficChart
              data={summary.daily}
              label="Bing clicks and impressions per day"
            />
          ) : (
            <div className="fk-chart-empty">
              No Bing traffic stored for these dates.
            </div>
          )}
        </div>
      </Panel>

      <Panel className="o-results" labelledBy="bing-results-title">
        <header className="o-res-head">
          <h2 className="o-sr" id="bing-results-title">
            {TAB_LABELS[tab]}
          </h2>
          <Seg
            label="Report"
            value={tab}
            onChange={(next) =>
              onSearchChange({
                tab: next,
                page: undefined,
                q: undefined,
                sort: undefined,
              })
            }
            options={BING_INSIGHTS_TABS.map((value) => ({
              value,
              label: TAB_LABELS[value],
            }))}
          />
        </header>
        {tab === "queries" || tab === "pages" || tab === "striking" ? (
          <BingPerformanceTab
            key={tab}
            projectId={projectId}
            tab={tab}
            dates={dates}
            search={search}
            onSearchChange={onSearchChange}
          />
        ) : tab === "crawl" ? (
          <BingCrawlHealthTab projectId={projectId} days={days} />
        ) : tab === "backlinks" ? (
          <BingBacklinksTab
            projectId={projectId}
            page={search.page ?? 1}
            pageSize={search.size ?? BING_DEFAULT_PAGE_SIZE}
            onPageChange={(page) => onSearchChange({ page })}
            onPageSizeChange={(size) =>
              onSearchChange({ size, page: undefined })
            }
          />
        ) : (
          <BingAiCitationsTab
            projectId={projectId}
            days={days}
            canImport={canManage}
          />
        )}
      </Panel>
    </>
  );
}
