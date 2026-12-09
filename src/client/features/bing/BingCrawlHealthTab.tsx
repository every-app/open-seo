import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { DataGrid, type GridColumn } from "@/client/components/optic";
import { QueryError } from "@/client/components/QueryState";
import { StatTile, StatTiles } from "@/client/components/StatTile";
import { BingCrawlChart } from "@/client/features/bing/BingCharts";
import { BingConnectionLost } from "@/client/features/bing/BingConnectionNotices";
import {
  bingCrawlHealthOptions,
  bingErrorMessage,
  formatBingDay,
} from "@/client/features/bing/bingQueries";
import { formatCount } from "@/client/features/search-performance/SearchPerformanceColumns";
import { GhostRows } from "@/client/features/settings/optic/layout";
import type { getBingCrawlHealth } from "@/serverFunctions/bing";

type CrawlHealth = Extract<
  Awaited<ReturnType<typeof getBingCrawlHealth>>,
  { connected: true }
>;
type OpenIssue = CrawlHealth["openIssues"]["rows"][number];
type ResolvedIssue = CrawlHealth["resolvedIssues"][number];
type Sitemap = CrawlHealth["sitemaps"][number];

function count(value: number | null | undefined): string {
  return value === null || value === undefined ? "–" : formatCount(value);
}

function day(value: string | null | undefined) {
  return (
    <span className="text-(--o-ink-2)">
      {value ? formatBingDay(value) : "–"}
    </span>
  );
}

function SubHead({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="fk-sub">
      <h3>{title}</h3>
      {hint ? <p>{hint}</p> : null}
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="fk-text">{children}</p>;
}

function issueLabels(labels: string[]) {
  return (
    <span className="fk-tags" title={labels.join(", ")}>
      {labels.map((label) => (
        <span key={label} className="o-ws-tag">
          {label}
        </span>
      ))}
    </span>
  );
}

const urlColumn = <T,>(
  header: string,
  url: (row: T) => string,
): GridColumn<T> => ({
  id: "url",
  header,
  width: "minmax(220px, 1.4fr)",
  cell: (row) => <span title={url(row)}>{url(row)}</span>,
});

const OPEN_COLUMNS: GridColumn<OpenIssue>[] = [
  urlColumn("URL", (issue) => issue.url),
  {
    id: "issue",
    header: "Issue",
    width: "minmax(160px, 1fr)",
    cell: (issue) => issueLabels(issue.labels),
  },
  {
    id: "http",
    header: "HTTP",
    width: "72px",
    align: "end",
    cell: (issue) => issue.httpCode ?? "–",
  },
  {
    id: "inLinks",
    header: "Links in",
    width: "88px",
    align: "end",
    hideBelow: 720,
    cell: (issue) => count(issue.inLinks),
  },
  {
    id: "firstSeen",
    header: "First seen",
    width: "112px",
    hideBelow: 860,
    cell: (issue) => day(issue.firstSeenAt),
  },
  {
    id: "lastSeen",
    header: "Last seen",
    width: "112px",
    hideBelow: 600,
    cell: (issue) => day(issue.lastSeenAt),
  },
];

const RESOLVED_COLUMNS: GridColumn<ResolvedIssue>[] = [
  urlColumn("URL", (issue) => issue.url),
  {
    id: "issue",
    header: "Issue",
    width: "minmax(160px, 1fr)",
    cell: (issue) => issueLabels(issue.labels),
  },
  {
    id: "resolved",
    header: "Resolved",
    width: "112px",
    cell: (issue) => day(issue.resolvedAt),
  },
];

const SITEMAP_COLUMNS: GridColumn<Sitemap>[] = [
  urlColumn("Sitemap", (sitemap) => sitemap.feedUrl),
  {
    id: "status",
    header: "Status",
    width: "minmax(140px, 180px)",
    cell: (sitemap) =>
      sitemap.noLongerReported ? (
        <span
          className="o-ws-tag fk-tag-warn"
          title={`Missing from Bing's list since ${formatBingDay(sitemap.lastSeenAt)}`}
        >
          No longer reported
        </span>
      ) : (
        (sitemap.status ?? "–")
      ),
  },
  {
    id: "urls",
    header: "URLs",
    width: "88px",
    align: "end",
    cell: (sitemap) => count(sitemap.urlCount),
  },
  {
    id: "lastCrawled",
    header: "Last crawled",
    width: "112px",
    hideBelow: 600,
    cell: (sitemap) => day(sitemap.lastCrawledAt),
  },
  {
    id: "submitted",
    header: "Submitted",
    width: "112px",
    hideBelow: 720,
    cell: (sitemap) => day(sitemap.submittedAt),
  },
];

/** Bingbot's crawl of the site: the daily series, the URLs it has problems
 *  with now, the ones that recovered, and the sitemaps it reads. */
export function BingCrawlHealthTab({
  projectId,
  days,
}: {
  projectId: string;
  days: number;
}) {
  const crawlQuery = useQuery(bingCrawlHealthOptions(projectId, days));

  if (crawlQuery.isPending) {
    return (
      <div className="fk-wait">
        <GhostRows rows={6} label="Loading crawl health" />
      </div>
    );
  }
  if (crawlQuery.isError) {
    return (
      <div className="fk-pad">
        <QueryError
          cause={crawlQuery.error}
          fallback={bingErrorMessage(
            crawlQuery.error,
            "Couldn't load Bing crawl data.",
          )}
          onRetry={() => void crawlQuery.refetch()}
          isRetrying={crawlQuery.isFetching}
        />
      </div>
    );
  }
  const health = crawlQuery.data;
  if (!health.connected) {
    return (
      <div className="fk-pad">
        <BingConnectionLost projectId={projectId} />
      </div>
    );
  }
  const latest = health.daily.at(-1);

  return (
    <>
      <SubHead
        title="Bingbot crawl"
        hint={
          latest
            ? `${formatBingDay(health.range.startDate)} – ${formatBingDay(health.range.endDate)} · Latest day: ${formatBingDay(latest.date)}`
            : "No crawl data stored for these dates yet."
        }
      />
      {latest ? (
        <>
          <StatTiles>
            <StatTile label="Crawled" value={count(latest.crawledPages)} />
            <StatTile label="In index" value={count(latest.inIndex)} />
            <StatTile
              label="Crawl errors"
              value={count(latest.crawlErrors)}
              tone={latest.crawlErrors ? "destructive" : undefined}
            />
            <StatTile
              label="Blocked by robots.txt"
              value={count(latest.blockedByRobotsTxt)}
            />
          </StatTiles>
          <div className="fk-chart">
            <BingCrawlChart data={health.daily} />
          </div>
        </>
      ) : null}

      <SubHead
        title={`Open issues (${formatCount(health.openIssues.totalCount)})`}
        hint={
          health.openIssues.totalCount > health.openIssues.rows.length
            ? `Showing the ${health.openIssues.rows.length} most recently seen.`
            : "URLs Bing reported a problem with on its last check. They also show up in site audits."
        }
      />
      {health.openIssues.rows.length === 0 ? (
        <Empty>Bing reports no crawl issues right now.</Empty>
      ) : (
        <DataGrid
          label="Open crawl issues"
          columns={OPEN_COLUMNS}
          rows={health.openIssues.rows}
          getRowId={(issue) => issue.url}
        />
      )}

      {health.resolvedIssues.length > 0 ? (
        <>
          <SubHead
            title="Recently resolved"
            hint="Issues Bing stopped reporting since the start of these dates."
          />
          <DataGrid
            label="Recently resolved crawl issues"
            columns={RESOLVED_COLUMNS}
            rows={health.resolvedIssues}
            getRowId={(issue) => issue.url}
          />
        </>
      ) : null}

      <SubHead
        title="Sitemaps"
        hint="The sitemaps and feeds Bing knows about. Ones Bing has dropped from its list stay here, marked as no longer reported."
      />
      {health.sitemaps.length === 0 ? (
        <Empty>
          Bing has no sitemaps for this site. Submit yours in Bing Webmaster
          Tools → Sitemaps so Bing finds new pages sooner.
        </Empty>
      ) : (
        <DataGrid
          label="Sitemaps Bing knows"
          columns={SITEMAP_COLUMNS}
          rows={health.sitemaps}
          getRowId={(sitemap) => sitemap.feedUrl}
        />
      )}
    </>
  );
}
