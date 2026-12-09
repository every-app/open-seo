import { useQuery } from "@tanstack/react-query";
import { GaugeIcon, WarningIcon } from "@phosphor-icons/react";
import { Line, LineChart, YAxis } from "recharts";
import { ChartContainer, type ChartConfig } from "@/client/components/ui/chart";
import {
  formatVital,
  WEB_VITAL_LABELS,
} from "@/client/features/analytics/WebVitalsTab";
import { getProjectCoreWebVitals } from "@/serverFunctions/coreWebVitals";
import type { WebVital, WebVitalRating } from "@/shared/web-vitals";
import { DashPanel, Ghost, MetaParts, PanelError, Stat } from "./parts";

const CORE_METRICS = ["lcp", "inp", "cls"] as const;
const OTHER_METRICS = ["fcp", "ttfb"] as const;

const sparklineConfig = {
  value: { label: "p75", color: "var(--o-dash-c1)" },
} satisfies ChartConfig;

/** Google's own field data for the project's site (mobile Chrome users,
 *  28-day p75) with a weekly sparkline per Core Web Vital. Renders nothing
 *  when the deployment has no Google API key. */
export function CoreWebVitalsCard({ projectId }: { projectId: string }) {
  const query = useQuery({
    queryKey: ["dashboardCoreWebVitals", projectId],
    queryFn: () => getProjectCoreWebVitals({ data: { projectId } }),
    staleTime: 60 * 60 * 1000,
  });
  const data = query.data;
  if (data?.status === "not_configured" || data?.status === "no_domain") {
    return null;
  }

  const ok = data?.status === "ok" ? data : null;

  return (
    <DashPanel
      id="core-web-vitals"
      title="Core Web Vitals"
      icon={<GaugeIcon aria-hidden />}
      meta={<MetaParts parts={["Chrome UX Report", "mobile"]} />}
      action={
        ok?.assessment ? (
          <span
            className="o-ws-status"
            data-tone={ok.assessment === "passed" ? "ok" : "bad"}
          >
            {ok.assessment === "passed" ? "Passed" : "Failed"}
          </span>
        ) : null
      }
    >
      {query.isError ? (
        <PanelError
          title="Couldn't load Chrome UX Report data"
          error={query.error}
          icon={WarningIcon}
          retrying={query.isFetching}
          onRetry={() => void query.refetch()}
        />
      ) : !data ? (
        <div className="o-dash-body" aria-busy>
          <div className="o-dash-stats" aria-hidden>
            {CORE_METRICS.map((metric) => (
              <div key={metric} className="o-stat">
                <Ghost width={40} height={6} />
                <Ghost width={64} height={14} className="o-dash-ghost-v" />
              </div>
            ))}
          </div>
        </div>
      ) : data.status === "no_data" ? (
        <div className="o-dash-body">
          <div className="o-dash-chart-empty o-dash-fill">
            Google has no Chrome UX Report data for {data.tried.join(" or ")}{" "}
            yet. It publishes field data only for sites with enough Chrome
            traffic.
          </div>
        </div>
      ) : (
        <div className="o-dash-body">
          <dl className="o-dash-stats fk-cwv-stats">
            {CORE_METRICS.map((metric) => {
              const row = data.metrics.find((m) => m.metric === metric);
              return (
                <Stat
                  key={metric}
                  label={WEB_VITAL_LABELS[metric]}
                  value={formatVital(metric, row?.p75 ?? null)}
                  nil={row?.p75 == null}
                >
                  <Rating rating={row?.rating ?? null} />
                  <Sparkline
                    metric={metric}
                    values={(data.history ?? []).map((week) => ({
                      endDate: week.endDate,
                      value: week[metric],
                    }))}
                  />
                </Stat>
              );
            })}
          </dl>
          <p className="o-dash-fresh">
            {data.collectionPeriod
              ? `${data.target}, to ${data.collectionPeriod.lastDate} · `
              : ""}
            {OTHER_METRICS.map((metric) => {
              const row = data.metrics.find((m) => m.metric === metric);
              return `${metric.toUpperCase()} ${formatVital(metric, row?.p75 ?? null)}`;
            }).join(" · ")}{" "}
            · 75th percentile of real visits over 28 days
            {data.history?.length ? "; lines show the weekly trend" : ""}.
          </p>
        </div>
      )}
    </DashPanel>
  );
}

function Rating({ rating }: { rating: WebVitalRating | null }) {
  if (!rating) return null;
  return (
    <span
      className="o-ws-status"
      data-tone={rating === "good" ? "ok" : rating === "poor" ? "bad" : "warn"}
    >
      {rating === "good"
        ? "Good"
        : rating === "poor"
          ? "Poor"
          : "Needs improvement"}
    </span>
  );
}

function Sparkline({
  metric,
  values,
}: {
  metric: WebVital;
  values: Array<{ endDate: string; value: number | null }>;
}) {
  if (values.filter((v) => v.value !== null).length < 2) return null;
  return (
    <ChartContainer
      config={sparklineConfig}
      className="mt-2 h-10 w-full"
      aria-label={`${WEB_VITAL_LABELS[metric]} weekly trend`}
    >
      <LineChart
        data={values}
        margin={{ top: 2, right: 2, bottom: 2, left: 2 }}
      >
        <YAxis hide domain={["auto", "auto"]} />
        <Line
          type="monotone"
          dataKey="value"
          stroke="var(--color-value)"
          strokeWidth={1.5}
          dot={false}
          connectNulls
          isAnimationActive={false}
        />
      </LineChart>
    </ChartContainer>
  );
}
