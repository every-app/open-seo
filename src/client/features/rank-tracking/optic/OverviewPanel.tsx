import { formatNextCheck } from "../scheduleTime";
import { formatRankCheckCost, scheduleLabel } from "@/shared/rank-tracking";
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { WarningIcon, ClockIcon, TrendUpIcon } from "@phosphor-icons/react";
import { Seg } from "@/client/components/optic";
import { CountryFlag } from "@/client/components/CountryFlag";
import { parseDbTimestamp } from "@/client/lib/db-timestamp";
import { getRankConfigTrend } from "@/serverFunctions/rank-tracking";
import { SERP_LANGUAGE_OPTIONS } from "@/shared/keyword-locations";
import { devicesLabel } from "@/shared/rank-tracking";
import type {
  RankTrackingConfig,
  RankTrackingRow,
} from "@/types/schemas/rank-tracking";
import {
  BucketLegend,
  DistributionChart,
  type DistributionPoint,
} from "./DistributionChart";
import {
  marketLabel,
  plural,
  signed,
  summarize,
  type Device,
} from "./positions";
import { MoversColumn } from "./Movers";

const RANGES = [
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
  { value: 730, label: "All" },
];

/**
 * The tracker at a glance: where its keywords rank now and what changed, how
 * the spread of positions moved over time, and the biggest moves to look at.
 */
export function OverviewPanel({
  config,
  projectId,
  rows,
  device,
  since,
  costUsd,
  hasHistory,
  queued,
  onOpenKeyword,
}: {
  config: RankTrackingConfig;
  projectId: string;
  rows: RankTrackingRow[];
  device: Device;
  /** "last week": read as "since last week". */
  since: string;
  costUsd: number | undefined;
  /** At least two checks on this device. */
  hasHistory: boolean;
  /** The scheduled check is past its time and hasn't started. */
  queued: boolean;
  onOpenKeyword: (row: RankTrackingRow) => void;
}) {
  const summary = useMemo(() => summarize(rows, device), [rows, device]);
  const depth = config.serpDepth;
  // With one check there is nothing to compare: the previous position is the
  // same check, so every keyword would read as "no change".
  const compared = hasHistory && summary.compared > 0;

  return (
    <section
      className="o-panel o-overview o-thick o-cast rt-overview"
      aria-labelledby="rt-domain-title"
    >
      <div className="o-ov-main">
        <div className="o-ov-top">
          <div className="o-ov-head">
            <h2 id="rt-domain-title" title={config.domain}>
              {config.domain}
            </h2>
          </div>
          <TrackerMeta config={config} costUsd={costUsd} />
          {summary.checked === 0 ? (
            <p className="rt-first-check">
              <ClockIcon aria-hidden />
              <span>
                No positions yet. They show here after the first check
                {queued
                  ? ", which is queued."
                  : config.scheduleInterval !== "manual" && config.nextCheckAt
                    ? `, due ${formatNextCheck(config.nextCheckAt)}.`
                    : "."}
              </span>
            </p>
          ) : (
            <dl className="o-metrics rt-metrics">
              <Metric
                label="Top 3"
                value={summary.top3}
                change={compared ? summary.top3 - summary.prevTop3 : null}
                since={since}
              />
              <Metric
                label="Top 10"
                value={summary.top10}
                change={compared ? summary.top10 - summary.prevTop10 : null}
                since={since}
              />
              <Metric
                label={`In the top ${depth}`}
                value={summary.ranking}
                of={summary.checked}
                change={compared ? summary.ranking - summary.prevRanking : null}
                since={since}
              />
              <div className="o-metric">
                <dt>Moved since {since}</dt>
                <dd>
                  {compared ? (
                    <span className="rt-moved">
                      <span
                        data-dir="up"
                        data-zero={
                          summary.up + summary.entered === 0 ? "" : undefined
                        }
                        title={`${summary.up} up, ${summary.entered} new`}
                      >
                        ↑ {summary.up + summary.entered}
                      </span>
                      <span
                        data-dir="down"
                        data-zero={
                          summary.down + summary.lost === 0 ? "" : undefined
                        }
                        title={`${summary.down} down, ${summary.lost} lost`}
                      >
                        ↓ {summary.down + summary.lost}
                      </span>
                    </span>
                  ) : (
                    <span className="o-v o-nil">–</span>
                  )}
                </dd>
              </div>
            </dl>
          )}
        </div>
        <TrendSection
          projectId={projectId}
          configId={config.id}
          device={device}
        />
      </div>
      <MoversColumn
        rows={rows}
        device={device}
        depth={depth}
        since={since}
        hasChecks={summary.checked > 0}
        compared={compared}
        onOpenKeyword={onOpenKeyword}
      />
    </section>
  );
}

function TrackerMeta({
  config,
  costUsd,
}: {
  config: RankTrackingConfig;
  costUsd: number | undefined;
}) {
  const market = marketLabel(config);
  const language =
    SERP_LANGUAGE_OPTIONS.find((option) => option.code === config.languageCode)
      ?.label ?? config.languageCode;
  const items: ReactNode[] = [
    <span
      key="market"
      className="rt-meta-market"
      title={config.locationName ?? undefined}
    >
      <CountryFlag locationCode={config.locationCode} className="o-flag" />
      {market}
    </span>,
    <span key="language">{language}</span>,
    <span
      key="devices"
      title={
        config.devices === "desktop"
          ? undefined
          : "Mobile results often differ from desktop. Search Console averages both, so its positions may not match."
      }
    >
      {devicesLabel(config.devices)}
    </span>,
    <span key="schedule">
      {config.scheduleInterval === "manual"
        ? "Checked by hand"
        : `${scheduleLabel(config.scheduleInterval)} checks`}
    </span>,
    <span key="depth">Top {config.serpDepth} results</span>,
  ];
  if (costUsd != null && costUsd > 0) {
    items.push(
      <span key="cost">
        Up to {formatRankCheckCost(costUsd)} for the next manual check
      </span>,
    );
  }
  return <p className="rt-meta">{items}</p>;
}

function Metric({
  label,
  value,
  of,
  change,
  since,
}: {
  label: string;
  value: number;
  of?: number;
  change: number | null;
  since: string;
}) {
  return (
    <div className="o-metric">
      <dt>{label}</dt>
      <dd>
        <span className="o-v">{value}</span>
        {of != null ? <span className="o-u">of {of}</span> : null}
        {change != null ? (
          <span
            className="rt-delta"
            data-dir={change > 0 ? "up" : change < 0 ? "down" : "same"}
            title={
              change === 0
                ? `No change since ${since}`
                : `${signed(change)} since ${since}`
            }
          >
            {change === 0 ? "±0" : signed(change)}
          </span>
        ) : null}
      </dd>
    </div>
  );
}

function TrendSection({
  projectId,
  configId,
  device,
}: {
  projectId: string;
  configId: string;
  device: Device;
}) {
  const [sinceDays, setSinceDays] = useState(730);
  const trendQuery = useQuery({
    queryKey: ["rankConfigTrend", projectId, configId, device, sinceDays],
    queryFn: () =>
      getRankConfigTrend({ data: { projectId, configId, device, sinceDays } }),
  });
  const points = useMemo<DistributionPoint[]>(
    () =>
      (trendQuery.data ?? []).map((point) => ({
        checkedAt: parseDbTimestamp(point.checkedAt).getTime(),
        top3: point.top3,
        top4to10: point.top4to10,
        top11to20: point.top11to20,
        notRanking: point.notRanking,
        notChecked: point.notChecked,
      })),
    [trendQuery.data],
  );
  const first = points[0];
  const last = points.at(-1);

  return (
    <div className="o-trend-wrap">
      <div className="o-sub-head">
        <h3 className="o-sub-title">
          Positions over time
          {points.length > 1 && first && last ? (
            <span className="o-hint">
              {plural(points.length, "check")} ·{" "}
              {new Date(first.checkedAt).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              })}{" "}
              –{" "}
              {new Date(last.checkedAt).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              })}
            </span>
          ) : null}
        </h3>
        <Seg
          size="sm"
          label="Time range"
          value={sinceDays}
          onChange={setSinceDays}
          options={RANGES}
        />
      </div>
      <BucketLegend />
      {trendQuery.isPending ? (
        <div className="rt-dist rt-dist-ghost" aria-busy>
          <div className="rt-dist-plot">
            {Array.from({ length: 12 }, (_, index) => (
              <div key={index} className="rt-dist-col">
                <span
                  className="o-ghost rt-dist-bar"
                  style={{ height: "88%" }}
                />
              </div>
            ))}
          </div>
        </div>
      ) : trendQuery.isError ? (
        <div className="o-chart-empty rt-chart-msg" role="alert">
          <span>
            <WarningIcon aria-hidden />
            Couldn't load the position history.{" "}
            <button
              type="button"
              className="rt-link"
              onClick={() => void trendQuery.refetch()}
            >
              Try again
            </button>
          </span>
        </div>
      ) : points.length <= 1 ? (
        <div className="o-chart-empty rt-chart-msg">
          <span>
            <TrendUpIcon aria-hidden />
            {points.length === 0
              ? sinceDays < 730
                ? "No checks in this range."
                : "The chart starts after the first check."
              : "One check so far. The trend fills in after the next one."}
          </span>
        </div>
      ) : (
        <DistributionChart
          points={points}
          label="Keywords in each band of positions, per check"
        />
      )}
    </div>
  );
}
