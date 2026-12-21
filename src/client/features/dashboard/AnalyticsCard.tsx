import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PlugsIcon, WarningIcon } from "@phosphor-icons/react";
import { percentChange } from "@/client/components/MetricsTable";
import { btnClass, SectionMessage } from "@/client/components/optic";
import { ANALYTICS_PROVIDERS } from "@/client/features/analytics/analyticsProviders";
import {
  formatCount,
  formatCtr,
} from "@/client/features/search-performance/SearchPerformanceColumns";
import { DashboardMetricFormat, AnalyticsProvider } from "@/shared/analytics";
import { getAnalyticsDashboardReport } from "@/serverFunctions/analytics";
import { AnalyticsConnectCard } from "./AnalyticsConnectCard";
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

const FORMATTERS: Record<DashboardMetricFormat, (value: number) => string> = {
  [DashboardMetricFormat.Count]: formatCount,
  [DashboardMetricFormat.Percent]: formatCtr,
};

const VS = "vs the previous 28 days";

/** A count's change in percent; a rate's in points. */
function metricChange(metric: {
  format: DashboardMetricFormat;
  current: number | null;
  previous: number | null;
}) {
  if (metric.format === DashboardMetricFormat.Count)
    return (
      <Delta
        change={percentChange(metric.current, metric.previous)}
        label={VS}
      />
    );
  return (
    <Delta
      change={
        metric.current !== null && metric.previous !== null
          ? Math.round((metric.current - metric.previous) * 1000) / 10
          : null
      }
      unit=" pts"
      label={VS}
    />
  );
}

/** Organic traffic from the project's active analytics provider over the last 28 days. */
export function AnalyticsCard({
  projectId,
  provider,
}: {
  projectId: string;
  provider: AnalyticsProvider | null;
}) {
  const reportQuery = useQuery({
    queryKey: ["dashboardAnalyticsReport", projectId, provider],
    queryFn: () => getAnalyticsDashboardReport({ data: { projectId } }),
    enabled: provider !== null,
  });
  const report = reportQuery.data;

  // No provider yet: the connect card asks which one and runs its setup.
  if (!provider) return <AnalyticsConnectCard projectId={projectId} />;

  // The active provider can change between the activation and report reads.
  const active = report?.connected ? report.provider : provider;
  const { name, Logo } = ANALYTICS_PROVIDERS[active];
  const manage = {
    to: "/p/$projectId/settings/integrations",
    params: { projectId },
    hash: "analytics",
  } as const;
  return (
    <DashPanel
      id="traffic"
      title="Organic traffic"
      icon={<Logo className="size-4" />}
      meta={<MetaParts parts={[name, "last 28 days"]} />}
      action={
        active === AnalyticsProvider.GoogleAnalytics ? (
          <PanelLink
            to="/p/$projectId"
            params={{ projectId }}
            search={{ tab: "analytics" }}
          >
            View details
          </PanelLink>
        ) : (
          <PanelLink {...manage}>Manage</PanelLink>
        )
      }
    >
      {reportQuery.isError ? (
        <PanelError
          title={`Couldn't load ${name} data`}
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
        // A revoked grant or key, or a property or project it can no longer
        // read: found only when the report runs.
        <SectionMessage
          icon={PlugsIcon}
          tone="warn"
          title={`${name} stopped accepting this project's connection`}
          actions={
            <Link {...manage} className={btnClass("secondary", "sm")}>
              Reconnect in settings
            </Link>
          }
        />
      ) : !report.headline ? (
        // A null headline (no report row) and 0 both land here: an empty
        // period would otherwise draw a flat line in an empty box.
        <div className="o-dash-body">
          <div className="o-dash-chart-empty o-dash-fill">
            No organic search traffic recorded in the last 28 days yet.
          </div>
        </div>
      ) : (
        <div className="o-dash-body">
          <dl className="o-dash-stats">
            {report.metrics.map((metric) => (
              <Stat
                key={metric.label}
                label={metric.label}
                value={
                  metric.current === null
                    ? "–"
                    : FORMATTERS[metric.format](metric.current)
                }
              >
                {metricChange(metric)}
              </Stat>
            ))}
          </dl>
          <TrendLines
            series={[
              {
                key: "value",
                label: report.trendLabel,
                color: "var(--o-dash-c1)",
                format: formatCount,
              },
            ]}
            data={report.trend}
            label={`Daily organic ${report.trendLabel.toLowerCase()}`}
          />
        </div>
      )}
    </DashPanel>
  );
}
