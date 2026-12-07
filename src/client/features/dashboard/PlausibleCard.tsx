import { PlausibleLogo } from "@/client/features/integrations/PlausibleLogo";
import { useQuery } from "@tanstack/react-query";
import { WarningIcon } from "@phosphor-icons/react";
import { percentChange } from "@/client/components/MetricsTable";
import { fmtInt } from "@/client/components/optic";
import { getPlausibleDashboardReport } from "@/serverFunctions/plausible";
import {
  PLAUSIBLE_PROBLEM_MESSAGES,
  plausibleReportQueryKey,
} from "@/shared/plausible";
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

type Totals = Extract<
  Awaited<ReturnType<typeof getPlausibleDashboardReport>>,
  { status: "ok" }
>["totals"];

const SERIES = [
  {
    key: "visits",
    label: "Visits",
    color: "var(--o-dash-c1)",
    format: fmtInt,
  },
];

const COUNTS = [
  { key: "visits", label: "Visits" },
  { key: "visitors", label: "Visitors" },
  { key: "pageviews", label: "Pageviews" },
] satisfies { key: keyof Totals; label: string }[];

const vs = "vs the previous 28 days";

/** Organic search visits from Plausible over the last 28 days. */
export function PlausibleCard({ projectId }: { projectId: string }) {
  const reportQuery = useQuery({
    queryKey: plausibleReportQueryKey(projectId),
    queryFn: () => getPlausibleDashboardReport({ data: { projectId } }),
    // Problems such as a rate limit should clear on the next visit.
    staleTime: (query) => (query.state.data?.status === "ok" ? 60 * 60_000 : 0),
  });
  const report = reportQuery.data;
  if (report?.status === "not_connected") return null;

  return (
    <DashPanel
      id="plausible"
      title="Organic traffic"
      icon={<PlausibleLogo className="size-4" />}
      meta={
        <MetaParts
          parts={[
            "Plausible",
            report?.status === "ok" ? report.siteId : null,
            "last 28 days",
          ]}
        />
      }
      action={
        <PanelLink
          to="/p/$projectId/settings/integrations"
          params={{ projectId }}
          hash="plausible"
        >
          Manage
        </PanelLink>
      }
    >
      {reportQuery.isError ? (
        <PanelError
          title="Couldn't load Plausible data"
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
      ) : report.status === "problem" ? (
        <div className="o-dash-body">
          <PanelError
            title={PLAUSIBLE_PROBLEM_MESSAGES[report.problem]}
            icon={WarningIcon}
            retrying={reportQuery.isFetching}
            onRetry={() => void reportQuery.refetch()}
          />
        </div>
      ) : !report.totals.visits ? (
        <div className="o-dash-body">
          <div className="o-dash-chart-empty o-dash-fill">
            No organic search traffic recorded in the last 28 days yet.
          </div>
        </div>
      ) : (
        <div className="o-dash-body">
          <dl className="o-dash-stats">
            {COUNTS.map(({ key, label }) => (
              <Stat key={key} label={label} value={fmtInt(report.totals[key])}>
                <Delta
                  change={percentChange(
                    report.totals[key],
                    report.prevTotals[key],
                  )}
                  label={vs}
                />
              </Stat>
            ))}
            <Stat
              label="Bounce rate"
              value={
                report.totals.bounceRate === null
                  ? "–"
                  : `${Math.round(report.totals.bounceRate)}%`
              }
            >
              <Delta
                change={
                  report.totals.bounceRate !== null &&
                  report.prevTotals.bounceRate !== null &&
                  report.prevTotals.visits
                    ? report.totals.bounceRate - report.prevTotals.bounceRate
                    : null
                }
                unit=" pts"
                lowerIsBetter
                label={vs}
              />
            </Stat>
          </dl>
          <TrendLines
            series={SERIES}
            data={report.trend}
            label="Daily organic visits"
          />
          {report.topPages.length ? (
            <>
              <div className="o-dash-list-head" aria-hidden>
                <span>Entry page from search</span>
                <span>Visitors</span>
              </div>
              <ul className="o-dash-list">
                {report.topPages.map((row) => (
                  <li key={row.page}>
                    <span className="o-dash-kw o-ws-mono">{row.page}</span>
                    <span className="o-tnum o-dash-n">
                      {fmtInt(row.visitors)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      )}
    </DashPanel>
  );
}
