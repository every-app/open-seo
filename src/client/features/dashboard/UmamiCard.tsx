import { useQuery } from "@tanstack/react-query";
import { ChartBarIcon, WarningIcon } from "@phosphor-icons/react";
import { percentChange } from "@/client/components/MetricsTable";
import {
  formatCount,
  formatCtr,
} from "@/client/features/search-performance/SearchPerformanceColumns";
import { getUmamiDashboardReport } from "@/serverFunctions/umami";
import {
  DashPanel,
  Delta,
  Ghost,
  MetaParts,
  PanelError,
  PanelLink,
  Stat,
} from "./parts";
import { TrendLines } from "./TrendLines";

const SERIES = [
  {
    key: "visitors",
    label: "Visitors",
    color: "var(--o-dash-c1)",
    format: formatCount,
  },
];

function formatDuration(seconds: number | null): string {
  if (seconds === null) return "–";
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

/** Organic search visitors from the project's Umami website, shown on the
 *  dashboard when Google Analytics isn't connected. */
export function UmamiCard({ projectId }: { projectId: string }) {
  const reportQuery = useQuery({
    queryKey: ["dashboardUmamiReport", projectId],
    queryFn: () => getUmamiDashboardReport({ data: { projectId } }),
  });
  const report = reportQuery.data;

  const vs = "vs the previous 28 days";
  return (
    <DashPanel
      id="traffic"
      title="Organic traffic"
      icon={<ChartBarIcon className="size-4" aria-hidden />}
      meta={<MetaParts parts={["Umami", "last 28 days"]} />}
      action={
        <PanelLink
          to="/p/$projectId/settings/integrations"
          params={{ projectId }}
          hash="umami"
        >
          Manage
        </PanelLink>
      }
    >
      {reportQuery.isError ? (
        <PanelError
          title="Couldn't load Umami data"
          error={reportQuery.error}
          icon={WarningIcon}
          retrying={reportQuery.isFetching}
          onRetry={() => void reportQuery.refetch()}
        />
      ) : !report ? (
        <div className="o-dash-body" aria-hidden>
          <div className="o-dash-stats">
            {[56, 48, 52, 40].map((width, index) => (
              <div key={index} className="o-stat">
                <Ghost width={72} height={6} />
                <Ghost width={width} height={14} className="o-dash-ghost-v" />
              </div>
            ))}
          </div>
          <div className="o-dash-ghost-chart o-short" />
        </div>
      ) : !report.connected ? (
        <div className="o-dash-body">
          <div className="o-dash-chart-empty o-dash-fill">
            Umami refused to share this project&rsquo;s data. Check the
            connection on the Integrations page.
          </div>
        </div>
      ) : !report.totals.visits ? (
        <div className="o-dash-body">
          <div className="o-dash-chart-empty o-dash-fill">
            No visits from search engines recorded in the last 28 days yet.
          </div>
        </div>
      ) : (
        <div className="o-dash-body">
          <dl className="o-dash-stats">
            <Stat label="Visitors" value={formatCount(report.totals.visitors)}>
              <Delta
                change={percentChange(
                  report.totals.visitors,
                  report.prevTotals.visitors,
                )}
                label={vs}
              />
            </Stat>
            <Stat label="Visits" value={formatCount(report.totals.visits)}>
              <Delta
                change={percentChange(
                  report.totals.visits,
                  report.prevTotals.visits,
                )}
                label={vs}
              />
            </Stat>
            <Stat
              label="Bounce rate"
              value={
                report.totals.bounceRate === null
                  ? "–"
                  : formatCtr(report.totals.bounceRate)
              }
              nil={report.totals.bounceRate === null}
            />
            <Stat
              label="Avg. visit"
              value={formatDuration(report.totals.avgVisitSeconds)}
              nil={report.totals.avgVisitSeconds === null}
            />
          </dl>
          <TrendLines
            series={SERIES}
            data={report.trend}
            label="Daily visitors from search engines"
          />
        </div>
      )}
    </DashPanel>
  );
}
