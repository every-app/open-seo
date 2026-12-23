import { useState, type ReactNode } from "react";
import { useQuery, type UseQueryOptions } from "@tanstack/react-query";
import { InfoIcon, WarningIcon } from "@phosphor-icons/react";
import { RateBar, Seg, SectionMessage } from "@/client/components/optic";
import type { AiTrend, AiTrendMetric } from "@/shared/ai-visibility";
import { Delta, EngineName } from "./marks";
import { SERIES, trendPoints, VisibilityChart } from "./VisibilityChart";
import { aiDay } from "./dates";

export const DEFAULT_AI_TREND_DAYS = 28;

type Days = AiTrend["days"];

/** Your brand's share of every tracked brand's mentions in the latest run. */
type ShareOfVoice = { share: number; rank: number; brands: number };

/** What the numbers can't show; an empty period is said by the chart. */
function notice(trend: AiTrend) {
  switch (trend.comparison) {
    case "incomplete":
      return "Fewer than 90% of planned answers were collected in one period, so no change is shown.";
    case "scope_changed":
      return "No prompt and AI model has answers for the same market and brand in both periods. The tracked scope changed, so the periods can't be compared.";
    default:
      return null;
  }
}

const rate = (value: number | null) =>
  value == null ? null : Math.round(value);

/**
 * The summary at the top of Prompt Tracking: how often AI answers name and
 * cite you over the chosen period, how that compares with the period before,
 * the trend run by run, and the same rates for each AI model.
 */
export function TrackingOverview<K extends readonly unknown[]>({
  trendOptions,
  brand,
  collecting,
  share,
  renderExport,
}: {
  trendOptions: (days: Days) => UseQueryOptions<AiTrend, Error, AiTrend, K>;
  brand: string;
  collecting: boolean;
  /** undefined while the latest answers load. */
  share: ShareOfVoice | null | undefined;
  renderExport?: (trend: AiTrend | undefined) => ReactNode;
}) {
  const [days, setDays] = useState<Days>(DEFAULT_AI_TREND_DAYS);
  const query = useQuery(trendOptions(days));
  const trend = query.data;
  const message = trend ? notice(trend) : null;
  const warning =
    trend?.comparison === "incomplete" || trend?.comparison === "scope_changed";
  const points = trend ? trendPoints(trend) : [];
  const byModel = trend && trend.engines.length > 1 ? trend.engines : null;
  const compared = trend?.comparison === "comparable";

  return (
    <section
      className="o-panel o-thick o-cast o-overview av-overview"
      // One column only once the trend shows a single model, so the panel
      // doesn't widen when the trend arrives.
      data-single={query.isError || (trend && !byModel) ? "" : undefined}
      aria-labelledby="av-brand"
    >
      <div className="o-ov-main">
        <div className="o-ov-top">
          <div
            className="o-ov-head"
            data-export={renderExport ? "" : undefined}
          >
            <h2 id="av-brand" title={brand}>
              {brand}
            </h2>
            <Seg
              label="Period"
              size="sm"
              value={days}
              onChange={setDays}
              options={[
                { value: 7, label: "7 days" },
                { value: 28, label: "28 days" },
                { value: 90, label: "90 days" },
              ]}
            />
            {renderExport?.(query.isError ? undefined : trend)}
          </div>
          {query.isError ? (
            <div className="av-gap-top">
              <SectionMessage
                icon={WarningIcon}
                tone="bad"
                title="Couldn’t load the visibility trend"
                actions={
                  <button
                    className="o-btn o-btn-secondary o-sm"
                    type="button"
                    disabled={query.isFetching}
                    onClick={() => void query.refetch()}
                  >
                    Try again
                  </button>
                }
              />
            </div>
          ) : (
            <dl className="o-metrics">
              <Metric
                label="Brand mentions"
                help="How often answers name your brand, averaged over prompts and AI models."
                value={trend ? rate(trend.mentions.current) : undefined}
                change={trend?.mentions}
                compared={compared}
              />
              <Metric
                label="Owned citations"
                help="How often answers cite a page on your site."
                value={trend ? rate(trend.citations.current) : undefined}
                change={trend?.citations}
                compared={compared}
              />
              <div
                className="o-metric"
                title="Your share of every tracked brand's mentions in the latest run with prompts included in metrics. Only non-branded prompts count."
              >
                <dt>Share of voice</dt>
                <dd>
                  {share === undefined ? (
                    <span className="o-ghost av-ghost-v" />
                  ) : share ? (
                    <>
                      <span className="o-v">{share.share}%</span>
                      <span className="o-u">
                        #{share.rank} of {share.brands}
                      </span>
                    </>
                  ) : (
                    <span className="o-v o-nil">–</span>
                  )}
                </dd>
              </div>
              <div className="o-metric">
                <dt>Answers collected</dt>
                <dd>
                  {trend && !trend.current.coverage.expected ? (
                    <span className="o-v o-nil">–</span>
                  ) : trend ? (
                    <>
                      <span className="o-v">
                        {trend.current.coverage.answered}
                      </span>
                      <span className="o-u">
                        of {trend.current.coverage.expected}
                      </span>
                    </>
                  ) : (
                    <span className="o-ghost av-ghost-v" />
                  )}
                </dd>
              </div>
            </dl>
          )}
          {message ? (
            <p
              className="o-notice av-notice"
              data-tone={warning ? "warn" : "info"}
              role="status"
            >
              {warning ? <WarningIcon aria-hidden /> : <InfoIcon aria-hidden />}
              <span>{message}</span>
            </p>
          ) : null}
        </div>
        <div className="o-trend-wrap">
          <div className="o-sub-head">
            <h3 className="o-sub-title">
              Visibility over time
              {trend ? (
                <span className="o-hint">
                  {aiDay(trend.current.start)} – {aiDay(trend.current.end)}
                </span>
              ) : null}
            </h3>
            <span className="av-key">
              {SERIES.map((series) => (
                <span key={series.key} className={series.className}>
                  <i aria-hidden />
                  {series.label}
                </span>
              ))}
            </span>
          </div>
          {query.isPending ? (
            <div className="av-chart av-chart-wait" aria-hidden>
              <span className="o-ghost" />
            </div>
          ) : query.isError ? (
            <div className="o-chart-empty av-chart-empty">
              The trend isn't available right now.
            </div>
          ) : points.length ? (
            <>
              <VisibilityChart points={points} />
              {points.length === 1 ? (
                <p className="av-chart-one">
                  One run in this period. The line starts with the next run.
                </p>
              ) : null}
            </>
          ) : (
            <div className="o-chart-empty av-chart-empty">
              {collecting
                ? "The first points appear when this run finishes."
                : `No non-branded prompts counted toward metrics in the last ${days} days.`}
            </div>
          )}
        </div>
      </div>
      {query.isPending ? (
        <div className="av-models" aria-hidden>
          <div className="o-sub-head">
            <span className="o-ghost" style={{ width: 96 }} />
          </div>
          {[0, 1, 2].map((index) => (
            <div key={index} className="av-models-ghost">
              <span className="o-ghost" style={{ width: 110 }} />
              <span className="o-ghost" />
              <span className="o-ghost" />
            </div>
          ))}
        </div>
      ) : byModel ? (
        <div className="av-models">
          <div className="o-sub-head">
            <h3 className="o-sub-title">By AI model</h3>
            <span className="av-key av-key-sm" aria-hidden>
              {SERIES.map((series) => (
                <span key={series.key} className={series.className}>
                  <i />
                  {series.key === "mention" ? "Mentions" : "Citations"}
                </span>
              ))}
            </span>
          </div>
          <ul className="av-models-list" aria-label="Rates by AI model">
            {byModel.map((row) => (
              <li key={row.engine}>
                <EngineName engine={row.engine} />
                <ModelBar
                  label="Brand mentions"
                  className="av-s-mention"
                  metric={row.mentions}
                  compared={compared}
                />
                <ModelBar
                  label="Owned citations"
                  className="av-s-citation"
                  metric={row.citations}
                  compared={compared}
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function Metric({
  label,
  help,
  value,
  change,
  compared,
}: {
  label: string;
  help: string;
  /** undefined while loading, null when there is nothing to rate. */
  value: number | null | undefined;
  change: AiTrendMetric | undefined;
  compared: boolean;
}) {
  return (
    <div className="o-metric" title={help}>
      <dt>{label}</dt>
      <dd>
        {value === undefined ? (
          <span className="o-ghost av-ghost-v" />
        ) : value === null ? (
          <span className="o-v o-nil">–</span>
        ) : (
          <>
            <span className="o-v">{value}%</span>
            {compared ? (
              <Delta change={change?.change ?? null} />
            ) : (
              <span className="o-u">no earlier period</span>
            )}
          </>
        )}
      </dd>
    </div>
  );
}

/** One rate for one AI model: a bar on the 0–100% scale, the value and its change. */
function ModelBar({
  label,
  className,
  metric,
  compared,
}: {
  label: string;
  className: string;
  metric: AiTrendMetric;
  compared: boolean;
}) {
  const value = rate(metric.current);
  return (
    <span
      className={`av-model-bar ${className}`}
      title={`${label}: ${value == null ? "no answers" : `${value}%`}`}
    >
      <RateBar value={value ?? 0} />
      <b>{value == null ? "–" : `${value}%`}</b>
      <span className="av-model-delta">
        {compared ? <Delta change={metric.change} short /> : null}
      </span>
    </span>
  );
}
