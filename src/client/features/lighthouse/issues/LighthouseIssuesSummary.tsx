import {
  ArrowSquareOutIcon,
  MonitorIcon,
  DeviceMobileIcon,
} from "@phosphor-icons/react";
import { ScoreRing, scoreBand } from "@/client/features/audit/display";
import { formatStartedAt } from "@/client/features/audit/shared";
import type { LighthouseMetrics, LighthouseScores } from "./types";

const METRICS: {
  key: keyof LighthouseMetrics;
  label: string;
  name: string;
}[] = [
  { key: "firstContentfulPaint", label: "FCP", name: "First Contentful Paint" },
  {
    key: "largestContentfulPaint",
    label: "LCP",
    name: "Largest Contentful Paint",
  },
  { key: "totalBlockingTime", label: "TBT", name: "Total Blocking Time" },
  { key: "speedIndex", label: "SI", name: "Speed Index" },
  { key: "timeToInteractive", label: "TTI", name: "Time to Interactive" },
  {
    key: "cumulativeLayoutShift",
    label: "CLS",
    name: "Cumulative Layout Shift",
  },
  {
    key: "interactionToNextPaint",
    label: "INP",
    name: "Interaction to Next Paint",
  },
  { key: "serverResponseTime", label: "TTFB", name: "Time to First Byte" },
];

/**
 * A metric's value as a short figure. Lighthouse writes TTFB as a sentence
 * ("Root document took 310 ms"), which wraps in the grid; show "310 ms" like
 * the others.
 */
function metricText(
  key: keyof LighthouseMetrics,
  value: LighthouseMetrics[keyof LighthouseMetrics],
) {
  if (key === "serverResponseTime" && value.numericValue != null)
    return `${Math.round(value.numericValue).toLocaleString()} ms`;
  return value.displayValue;
}

/** The checked page, its four scores and its speed metrics. */
export function LighthouseIssuesSummary({
  finalUrl,
  strategy,
  scannedAt,
  scores,
  metrics,
}: {
  finalUrl: string;
  strategy: "mobile" | "desktop";
  scannedAt: string;
  scores: LighthouseScores | null;
  metrics: LighthouseMetrics | null;
}) {
  const metricItems = metrics
    ? METRICS.filter((metric) => metrics[metric.key].displayValue != null)
    : [];
  let path = finalUrl;
  try {
    const url = new URL(finalUrl);
    path = url.pathname + url.search;
  } catch {
    // Keep the raw value.
  }

  return (
    <section
      className="o-panel o-thick o-cast o-lh-sum"
      aria-labelledby="lh-title"
    >
      <header className="o-lh-head">
        <div className="o-idetail-meta">
          <span className="o-device">
            {strategy === "mobile" ? (
              <DeviceMobileIcon aria-hidden />
            ) : (
              <MonitorIcon aria-hidden />
            )}
            {strategy === "mobile" ? "Mobile" : "Desktop"}
          </span>
          <span className="o-tnum">Checked {formatStartedAt(scannedAt)}</span>
        </div>
        <h2 id="lh-title" title={finalUrl}>
          {path}
        </h2>
        <a
          className="o-btn o-btn-secondary o-sm o-open"
          href={finalUrl}
          target="_blank"
          rel="noreferrer"
        >
          <ArrowSquareOutIcon aria-hidden />
          Open page
        </a>
      </header>
      {scores || metricItems.length > 0 ? (
        <div className="o-lh-body">
          {scores ? (
            <div className="o-rings">
              <ScoreRing label="Performance" score={scores.performance} />
              <ScoreRing label="Accessibility" score={scores.accessibility} />
              <ScoreRing
                label="Best practices"
                score={scores["best-practices"]}
              />
              <ScoreRing label="SEO" score={scores.seo} />
            </div>
          ) : null}
          {metricItems.length > 0 && metrics ? (
            <dl className="o-lh-metrics">
              {metricItems.map((metric) => {
                const value = metrics[metric.key];
                const band = scoreBand(
                  value.score == null ? null : Math.round(value.score * 100),
                );
                return (
                  <div key={metric.key} title={metric.name}>
                    <dt>
                      {metric.label}
                      <span className="o-sr"> ({metric.name})</span>
                    </dt>
                    <dd data-band={band ?? undefined} className="o-tnum">
                      {metricText(metric.key, value)}
                    </dd>
                  </div>
                );
              })}
            </dl>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
