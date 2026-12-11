import { useQuery } from "@tanstack/react-query";
import { sort } from "remeda";
import {
  WarningIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  TrendUpIcon,
} from "@phosphor-icons/react";
import { cn } from "cn";
import { fmtInt } from "@/client/components/optic";
import {
  getLatestRankResults,
  getRankTrackingConfigSummaries,
} from "@/serverFunctions/rank-tracking";
import type { RankTrackingRow } from "@/types/schemas/rank-tracking";
import {
  DashPanel,
  Delta,
  formatDay,
  Ghost,
  MetaParts,
  PanelError,
  PanelLink,
  Stat,
} from "./parts";

type Summary = Awaited<
  ReturnType<typeof getRankTrackingConfigSummaries>
>[number];

type Move = {
  id: string;
  keyword: string;
  position: number | null;
  previous: number | null;
  /** Places gained (positive) or lost (negative); entering or leaving the
   *  checked depth counts from just past it. */
  change: number;
};

const bare = (value: string) => value.replace(/^www\./, "").toLowerCase();

const average = (values: number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;

/** The tracked site that matches the project's website, else the latest checked. */
function pickConfig(configs: Summary[], domain: string | null) {
  const own = domain
    ? configs.find((config) => bare(config.domain) === bare(domain))
    : undefined;
  if (own) return own;
  return sort(configs, (a, b) =>
    (b.lastRunCompletedAt ?? "").localeCompare(a.lastRunCompletedAt ?? ""),
  )[0];
}

function summarise(
  rows: RankTrackingRow[],
  device: "desktop" | "mobile",
  depth: number,
) {
  const results = rows.map((row) => ({ row, result: row[device] }));
  const count = (
    pick: (r: (typeof results)[number]["result"]) => number | null,
    limit: number,
  ) =>
    results.filter(({ result }) => {
      const value = pick(result);
      return value != null && value <= limit;
    }).length;
  const ranking = results.filter(({ result }) => result.position != null);
  const ranked = results.filter(
    ({ result }) => result.previousPosition != null,
  );
  const hasPrevious = ranked.length > 0;

  const moves: Move[] = [];
  for (const { row, result } of results) {
    const { position, previousPosition: previous } = result;
    if (position == null && previous == null) continue;
    const change = (previous ?? depth + 1) - (position ?? depth + 1);
    if (change !== 0 && hasPrevious)
      moves.push({
        id: row.trackingKeywordId,
        keyword: row.keyword,
        position,
        previous,
        change,
      });
  }
  moves.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));

  const top3 = count((r) => r.position, 3);
  const top10 = count((r) => r.position, 10);
  const avg = average(ranking.map(({ result }) => result.position ?? 0));
  const prevAvg = average(
    ranked.map(({ result }) => result.previousPosition ?? 0),
  );
  return {
    checked: results.some(({ result }) => result.checkedAt != null),
    hasPrevious,
    top3,
    top3Change: hasPrevious ? top3 - count((r) => r.previousPosition, 3) : null,
    top10,
    top10Change: hasPrevious
      ? top10 - count((r) => r.previousPosition, 10)
      : null,
    avg,
    avgChange:
      avg != null && prevAvg != null
        ? Math.round((avg - prevAvg) * 10) / 10
        : null,
    up: moves.filter((move) => move.change > 0).length,
    down: moves.filter((move) => move.change < 0).length,
    moves,
  };
}

/** The project's trackers. The dashboard waits for it before showing the
 *  overview, since it decides whether this panel takes a grid cell. */
export function rankSummariesQueryOptions(projectId: string) {
  return {
    queryKey: ["rankTrackingConfigSummaries", projectId],
    queryFn: () => getRankTrackingConfigSummaries({ data: { projectId } }),
  };
}

/**
 * Rank tracking at a glance: how many tracked keywords sit in the top 3 and
 * top 10 against a week earlier, and the biggest moves. Shown only once a site
 * is tracked; reads stored checks, so opening it costs nothing.
 */
export function RankingsPanel({
  projectId,
  domain,
}: {
  projectId: string;
  domain: string | null;
}) {
  const summariesQuery = useQuery(rankSummariesQueryOptions(projectId));
  const configs = (summariesQuery.data ?? []).filter(
    (config) => config.isActive,
  );
  const config = configs.length ? pickConfig(configs, domain) : undefined;
  const resultsQuery = useQuery({
    queryKey: ["rankTrackingResults", projectId, config?.id, "7d"],
    queryFn: () =>
      getLatestRankResults({
        data: { projectId, configId: config!.id, comparePeriod: "7d" },
      }),
    enabled: Boolean(config),
  });

  // Nothing tracked yet: the panel stays out of the way. A failed list stays
  // quiet too, since the rest of the dashboard doesn't depend on it.
  if (!config) return null;

  const device = config.devices === "mobile" ? "mobile" : "desktop";
  const data = resultsQuery.data;
  const summary = data ? summarise(data.rows, device, config.serpDepth) : null;
  const vs = "vs a week earlier";

  return (
    <DashPanel
      id="rankings"
      title="Rankings"
      icon={<TrendUpIcon className="o-dash-src-ic" aria-hidden />}
      meta={
        <MetaParts
          parts={[
            config.domain,
            config.devices === "both" && "desktop",
            config.lastRunCompletedAt &&
              `checked ${formatDay(config.lastRunCompletedAt)}`,
          ]}
        />
      }
      action={
        configs.length > 1 ? (
          <PanelLink to="/p/$projectId/rank-tracking" params={{ projectId }}>
            All {configs.length} sites
          </PanelLink>
        ) : (
          <PanelLink
            to="/p/$projectId/rank-tracking/$configId"
            params={{ projectId, configId: config.id }}
          >
            Rank tracking
          </PanelLink>
        )
      }
    >
      {resultsQuery.isError ? (
        <PanelError
          title="Couldn't load rankings"
          error={resultsQuery.error}
          icon={WarningIcon}
          retrying={resultsQuery.isFetching}
          onRetry={() => void resultsQuery.refetch()}
        />
      ) : !summary ? (
        <div className="o-dash-body" aria-hidden>
          <div className="o-dash-stats">
            {[40, 40, 48].map((width, index) => (
              <div key={index} className="o-stat">
                <Ghost width={72} height={6} />
                <Ghost width={width} height={14} className="o-dash-ghost-v" />
              </div>
            ))}
          </div>
          <ul className="o-dash-list o-dash-moves">
            {[60, 48, 66, 52, 40].map((width, index) => (
              <li key={index}>
                <Ghost width={`${width}%`} />
                <Ghost width={24} className="o-dash-n" />
                <Ghost width={32} className="o-dash-n" />
              </li>
            ))}
          </ul>
        </div>
      ) : !summary.checked ? (
        <div className="o-msg o-compact o-dash-fill">
          <span className="o-ic">
            <TrendUpIcon aria-hidden />
          </span>
          <h3>Waiting for the first check</h3>
          <p>
            Positions for {fmtInt(config.keywordCount)} keywords appear here
            once {config.domain} has been checked.
          </p>
        </div>
      ) : (
        <div className="o-dash-body">
          <dl className="o-dash-stats">
            <Stat label="In the top 3" value={fmtInt(summary.top3)}>
              <Delta change={summary.top3Change} unit="" label={vs} />
            </Stat>
            <Stat label="In the top 10" value={fmtInt(summary.top10)}>
              <Delta change={summary.top10Change} unit="" label={vs} />
            </Stat>
            <Stat
              label="Average position"
              value={summary.avg == null ? "–" : summary.avg.toFixed(1)}
              nil={summary.avg == null}
            >
              <Delta
                change={summary.avgChange}
                unit=""
                lowerIsBetter
                label={vs}
              />
            </Stat>
          </dl>
          <div className="o-dash-chart-head">
            <h3 className="o-sub-title">Biggest moves</h3>
            {summary.hasPrevious ? (
              <span className="o-hint o-tnum">
                {fmtInt(summary.up)} up · {fmtInt(summary.down)} down of{" "}
                {fmtInt(data?.rows.length ?? 0)}
              </span>
            ) : null}
          </div>
          {!summary.hasPrevious ? (
            <p className="o-dash-quiet">
              Moves show after the next check, compared with this one.
            </p>
          ) : summary.moves.length === 0 ? (
            <p className="o-dash-quiet">No position changes this week.</p>
          ) : (
            <ul className="o-dash-list o-dash-moves">
              {summary.moves.slice(0, 5).map((move) => (
                <li key={move.id}>
                  <span className="o-dash-kw" title={move.keyword}>
                    {move.keyword}
                  </span>
                  <span
                    className={cn(
                      "o-tnum o-dash-n",
                      move.position == null && "o-nil",
                    )}
                    title={
                      move.position == null
                        ? `Not in the top ${config.serpDepth}`
                        : `Position ${move.position}`
                    }
                  >
                    {move.position == null ? "–" : `#${move.position}`}
                  </span>
                  <MoveLabel move={move} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </DashPanel>
  );
}

function MoveLabel({ move }: { move: Move }) {
  if (move.previous == null)
    return <span className="o-delta o-up o-dash-move">New</span>;
  if (move.position == null)
    return <span className="o-delta o-down o-dash-move">Lost</span>;
  const Icon = move.change > 0 ? ArrowUpIcon : ArrowDownIcon;
  return (
    <span
      className={cn("o-delta o-dash-move", move.change > 0 ? "o-up" : "o-down")}
      title={`Was #${move.previous}`}
    >
      <Icon aria-hidden />
      <span className="o-sr">{move.change > 0 ? "Up" : "Down"} </span>
      {Math.abs(move.change)}
    </span>
  );
}
