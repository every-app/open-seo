import { useQuery } from "@tanstack/react-query";
import { GaugeIcon } from "@phosphor-icons/react";
import {
  DataGrid,
  Panel,
  SectionMessage,
  type GridColumn,
} from "@/client/components/optic";
import type { AnalyticsTabProps } from "@/client/features/analytics/AnalyticsPage";
import { LiveRead, Section } from "@/client/features/analytics/AnalyticsParts";
import { webVitalsOptions } from "@/client/features/analytics/analyticsQueries";
import { formatCount } from "@/client/features/search-performance/SearchPerformanceColumns";
import type { getUmamiWebVitals } from "@/serverFunctions/umamiAnalytics";
import type { WebVital, WebVitalRating } from "@/shared/web-vitals";

type Rating = WebVitalRating | null;

export const WEB_VITAL_LABELS = {
  lcp: "Largest Contentful Paint",
  inp: "Interaction to Next Paint",
  cls: "Cumulative Layout Shift",
  fcp: "First Contentful Paint",
  ttfb: "Time to First Byte",
} as const satisfies Record<WebVital, string>;

export function formatVital(metric: WebVital, value: number | null) {
  if (value === null) return "—";
  if (metric === "cls") return value.toFixed(2);
  return value >= 1000
    ? `${(value / 1000).toFixed(2)} s`
    : `${Math.round(value)} ms`;
}

function RatingBadge({ rating }: { rating: Rating }) {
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

type VitalsRow = Extract<
  Awaited<ReturnType<typeof getUmamiWebVitals>>,
  { connected: true }
>["pages"][number];

/** Largest Contentful Paint percentiles for one page, device or browser. */
function vitalsColumns(column: string): GridColumn<VitalsRow>[] {
  return [
    {
      id: "name",
      header: column,
      width: "minmax(160px, 1fr)",
      cell: (row) => <span title={row.name}>{row.name}</span>,
    },
    {
      id: "p50",
      header: "p50",
      width: "88px",
      align: "end",
      hideBelow: 560,
      cell: (row) => formatVital("lcp", row.p50),
    },
    {
      id: "p75",
      header: "p75",
      width: "88px",
      align: "end",
      cell: (row) => formatVital("lcp", row.p75),
    },
    {
      id: "p95",
      header: "p95",
      width: "88px",
      align: "end",
      hideBelow: 560,
      cell: (row) => formatVital("lcp", row.p95),
    },
    {
      id: "samples",
      header: "Samples",
      width: "96px",
      align: "end",
      hideBelow: 640,
      cell: (row) => formatCount(row.count),
    },
    {
      id: "rating",
      header: "Rating",
      width: "160px",
      cell: (row) => <RatingBadge rating={row.rating} />,
    },
  ];
}

/** Web Vitals percentiles from Umami's performance report. */
export function WebVitalsTab({ projectId, dates, channel }: AnalyticsTabProps) {
  const query = useQuery(webVitalsOptions(projectId, { ...dates, channel }));
  return (
    <LiveRead
      projectId={projectId}
      query={query}
      frame="panel"
      fallback="Couldn't load Web Vitals from Umami."
    >
      {(result) =>
        !result.available ? (
          <Panel>
            <SectionMessage
              icon={GaugeIcon}
              title="Web Vitals aren't available on this Umami version"
            >
              Umami reports Web Vitals from version 3.2. Upgrade the instance to
              see them here.
            </SectionMessage>
          </Panel>
        ) : !result.hasData ? (
          <Panel>
            <SectionMessage icon={GaugeIcon} title="No Web Vitals data">
              Umami records Web Vitals only when its tracking script has
              performance tracking on. Add{" "}
              <code>data-performance=&quot;true&quot;</code> to the Umami{" "}
              <code>&lt;script&gt;</code> tag on your site; real visits then
              fill this tab.
            </SectionMessage>
          </Panel>
        ) : (
          <>
            <Section
              title="Web Vitals"
              description={`${formatCount(result.sampleCount)} measurements from real visits. Ratings use the 75th percentile and Google’s Core Web Vitals thresholds.`}
            >
              <dl className="fk-stats">
                {result.metrics.map((metric) => (
                  <div key={metric.metric} className="fk-stat">
                    <dt className="flex items-center gap-3">
                      <span title={WEB_VITAL_LABELS[metric.metric]}>
                        {metric.metric.toUpperCase()}
                      </span>
                      <RatingBadge rating={metric.rating} />
                    </dt>
                    <dd className="o-v">
                      {formatVital(metric.metric, metric.p75)}
                    </dd>
                    <dd className="fk-stat-hint">
                      {WEB_VITAL_LABELS[metric.metric]} · p50{" "}
                      {formatVital(metric.metric, metric.p50)} · p95{" "}
                      {formatVital(metric.metric, metric.p95)}
                    </dd>
                    <dd className="fk-stat-hint">
                      Good ≤ {formatVital(metric.metric, metric.thresholds[0])},
                      poor &gt;{" "}
                      {formatVital(metric.metric, metric.thresholds[1])}
                    </dd>
                  </div>
                ))}
              </dl>
            </Section>
            {(
              [
                ["Largest Contentful Paint by page", "Page", result.pages],
                ["By device", "Device", result.devices],
                ["By browser", "Browser", result.browsers],
              ] as const
            ).map(([title, column, rows]) =>
              rows.length === 0 ? null : (
                <Section key={title} title={title}>
                  <DataGrid
                    label={title}
                    columns={vitalsColumns(column)}
                    rows={[...rows]}
                    getRowId={(row) => row.name}
                  />
                </Section>
              ),
            )}
          </>
        )
      }
    </LiveRead>
  );
}
