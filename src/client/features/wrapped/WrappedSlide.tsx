import type { ReactNode, Ref } from "react";
import { ArrowRightIcon } from "@phosphor-icons/react";
import { fmtCompact, fmtInt } from "@/client/components/optic";
import { WORDMARK_SRC } from "@/client/components/Wordmark";
import {
  ActivityCalendar,
  AreaTrend,
  ClimbTrack,
  Contours,
  Ridge,
  WeekBars,
} from "@/client/features/wrapped/wrappedCharts";
import { SummaryTiles } from "@/client/features/wrapped/WrappedSummaryTiles";
import {
  activityTotal,
  baselineLabel,
  fullWeeks,
  headline,
  introSeries,
  pagePath,
  describeChange,
  periodLabel,
  periodName,
  top10Series,
  WrappedSlideKind,
  type WrappedDeckData,
} from "@/client/features/wrapped/wrappedSlides";

// Each slide is a sheet from one survey: its own paper colour and a hill on
// its contour map, the same in light and dark mode so a saved PNG looks the
// same whoever saves it.
const SHEETS = {
  [WrappedSlideKind.Intro]: { tone: "pine", seed: 11, summit: [430, 150] },
  [WrappedSlideKind.Clicks]: { tone: "paper", seed: 23, summit: [470, 120] },
  [WrappedSlideKind.Impressions]: {
    tone: "signal",
    seed: 37,
    summit: [80, 140],
  },
  [WrappedSlideKind.Query]: { tone: "glacier", seed: 41, summit: [460, 520] },
  [WrappedSlideKind.Page]: { tone: "sand", seed: 53, summit: [90, 560] },
  [WrappedSlideKind.Rankings]: {
    tone: "graphite",
    seed: 67,
    summit: [470, 180],
  },
  [WrappedSlideKind.Activity]: { tone: "paper", seed: 71, summit: [90, 130] },
  [WrappedSlideKind.Summary]: { tone: "pine", seed: 83, summit: [270, 330] },
} as const satisfies Record<
  WrappedSlideKind,
  { tone: string; seed: number; summit: readonly [number, number] }
>;
const DARK_TONES = new Set<string>(["pine", "signal", "graphite"]);
// Every slide carries both shades of the wordmark, so stepping between a
// dark and a light slide never shows the last slide's shade while the other
// one downloads.
const WORDMARK_SHADES = ["white", "black"] as const;

export function WrappedSlide({
  kind,
  deck,
  index,
  total,
  slideRef,
}: {
  kind: WrappedSlideKind;
  deck: WrappedDeckData;
  index: number;
  total: number;
  slideRef?: Ref<HTMLDivElement>;
}) {
  const sheet = SHEETS[kind];
  const shade = DARK_TONES.has(sheet.tone) ? "white" : "black";
  return (
    <div ref={slideRef} className="wr-slide" data-tone={sheet.tone}>
      <Contours seed={sheet.seed} cx={sheet.summit[0]} cy={sheet.summit[1]} />
      {kind === WrappedSlideKind.Intro ? (
        <Ridge {...introSeries(deck)} seed={sheet.seed} />
      ) : null}
      <div className="wr-slide-in">
        <header className="wr-top">
          {WORDMARK_SHADES.map((option) => (
            <img
              key={option}
              className="wr-wordmark"
              src={WORDMARK_SRC[option]}
              alt={option === shade ? "OpenSEO" : ""}
              hidden={option !== shade}
            />
          ))}
          <span className="wr-folio">
            <b>{index + 1}</b> / {total}
          </span>
        </header>
        <div className="wr-main" data-kind={kind}>
          <SlideBody kind={kind} deck={deck} />
        </div>
        <footer className="wr-foot">
          <span className="wr-site">
            {deck.project.domain ?? deck.project.name} ·{" "}
            {periodLabel(deck.period)}
          </span>
          <span>openseo.so</span>
        </footer>
      </div>
    </div>
  );
}

function SlideBody({
  kind,
  deck,
}: {
  kind: WrappedSlideKind;
  deck: WrappedDeckData;
}) {
  const { search, rankings, activity, period } = deck;
  switch (kind) {
    case WrappedSlideKind.Intro:
      return (
        <>
          <h2 className="wr-title">{headline(deck)}</h2>
          <p className="wr-lede">
            Your {period.endDate.slice(0, 4)} SEO Wrapped
            {/* "Default" is the auto-created project's placeholder name. */}
            {deck.project.name === "Default"
              ? "."
              : ` for ${deck.project.name}.`}
          </p>
        </>
      );
    case WrappedSlideKind.Clicks:
      if (!search) return null;
      return (
        <>
          <div className="wr-lead">
            <p className="wr-big">{fmtInt(search.clicks)}</p>
            <p className="wr-label">clicks from Google</p>
            <Change
              current={search.clicks}
              previous={search.prevClicks}
              period={period}
            />
          </div>
          <figure className="wr-figure">
            <WeekBars
              before={fullWeeks(search.prevWeeklyClicks, period)}
              after={fullWeeks(search.weeklyClicks, period)}
              height={178}
            />
            <Legend
              items={[
                ["before", "Before"],
                ["now", periodName(period)],
                [
                  "peak",
                  `Best week ${fmtInt(Math.max(...fullWeeks(search.weeklyClicks, period)))}`,
                ],
              ]}
            />
          </figure>
        </>
      );
    case WrappedSlideKind.Impressions: {
      if (!search) return null;
      // Only a better average position: impressions that grow from new,
      // deeper searches often pull it down.
      const position =
        search.position !== null &&
        search.prevPosition !== null &&
        search.position <= search.prevPosition
          ? { from: search.prevPosition, to: search.position }
          : null;
      return (
        <>
          <div className="wr-lead">
            <p className="wr-big">{fmtCompact(search.impressions)}</p>
            <p className="wr-label">times you showed up in Google</p>
            <Change
              current={search.impressions}
              previous={search.prevImpressions}
              period={period}
            />
          </div>
          <figure className="wr-figure">
            <AreaTrend
              values={fullWeeks(search.weeklyImpressions, period)}
              height={position ? 150 : 211}
              zoom
            />
          </figure>
          {position ? (
            <div className="wr-position">
              <span className="wr-position-label">Average position</span>
              <ClimbTrack from={position.from} to={position.to} width={460} />
              <span className="wr-axis">
                <span>#1</span>
                <span>
                  {position.from.toFixed(1)}
                  <ArrowRightIcon aria-hidden />
                  <b>{position.to.toFixed(1)}</b>
                </span>
                <span>#20+</span>
              </span>
            </div>
          ) : null}
        </>
      );
    }
    case WrappedSlideKind.Query:
    case WrappedSlideKind.Page: {
      const gain =
        kind === WrappedSlideKind.Query ? search?.topQuery : search?.topPage;
      if (!gain) return null;
      return (
        <>
          <div className="wr-lead">
            {kind === WrappedSlideKind.Query ? (
              <h2 className="wr-quote">“{gain.key}”</h2>
            ) : (
              <h2 className="wr-path">{pagePath(gain.key)}</h2>
            )}
            <p className="wr-label">
              {kind === WrappedSlideKind.Query
                ? "was your breakout search"
                : "was your fastest-growing page"}
            </p>
            <p className="wr-change" data-direction="up">
              +{fmtInt(gain.clicks - gain.prevClicks)} clicks
            </p>
          </div>
          <figure className="wr-figure">
            <AreaTrend
              values={[
                ...fullWeeks(gain.prevWeeklyClicks, period),
                ...fullWeeks(gain.weeklyClicks, period),
              ]}
              split={fullWeeks(gain.prevWeeklyClicks, period).length}
            />
            <div className="wr-compare">
              <span>
                <small>Before</small>
                {fmtInt(gain.prevClicks)}
              </span>
              <ArrowRightIcon aria-hidden />
              <span>
                <small>{periodName(period)}</small>
                <b>{fmtInt(gain.clicks)}</b>
              </span>
            </div>
          </figure>
        </>
      );
    }
    case WrappedSlideKind.Rankings: {
      if (!rankings) return null;
      const trend = top10Series(rankings);
      return (
        <>
          <p className="wr-big">
            {rankings.top10Before}
            <ArrowRightIcon aria-hidden className="wr-big-arrow" />
            {rankings.top10Now}
          </p>
          <p className="wr-label">keywords in Google’s top 10</p>
          {trend.length > 1 ? (
            <figure className="wr-figure">
              <AreaTrend values={trend} height={104} />
            </figure>
          ) : null}
          {rankings.climbers.length > 0 ? (
            <ol className="wr-climbs">
              {rankings.climbers.slice(0, 4).map((climber) => (
                <li key={climber.keyword}>
                  <span className="wr-climb-label">{climber.keyword}</span>
                  <ClimbTrack from={climber.from} to={climber.to} width={150} />
                  <span className="wr-climb-value">
                    {climber.from === null ? "–" : `#${climber.from}`}
                    <ArrowRightIcon aria-hidden />
                    <b>#{climber.to}</b>
                  </span>
                </li>
              ))}
            </ol>
          ) : null}
        </>
      );
    }
    case WrappedSlideKind.Activity:
      if (!activity) return null;
      return (
        <>
          <p className="wr-big">{fmtInt(activityTotal(activity))}</p>
          <p className="wr-label">actions you took in OpenSEO</p>
          <figure className="wr-figure">
            <ActivityCalendar
              days={activity.days}
              startDate={period.startDate}
              length={period.days}
            />
          </figure>
          <dl className="wr-tally">
            <Tally count={activity.audits} label="Site audits">
              {activity.pagesCrawled > 0
                ? `${fmtCompact(activity.pagesCrawled)} pages`
                : null}
            </Tally>
            <Tally count={activity.rankChecks} label="Rank checks" />
            <Tally count={activity.aiChecks} label="AI visibility checks" />
            <Tally count={activity.reports} label="Reports" />
            <Tally count={activity.savedKeywords} label="Keywords saved" />
          </dl>
        </>
      );
    case WrappedSlideKind.Summary:
      return (
        <>
          <h2 className="wr-heading">
            {deck.project.domain ?? deck.project.name}, wrapped
          </h2>
          <div className="wr-bento">
            <SummaryTiles deck={deck} />
          </div>
        </>
      );
  }
}

function Change({
  current,
  previous,
  period,
}: {
  current: number;
  previous: number;
  period: WrappedDeckData["period"];
}) {
  const change = describeChange(current, previous);
  if (change === null)
    return <p className="wr-change">Up from none in {baselineLabel(period)}</p>;
  return (
    <p className="wr-change" data-direction={change.direction}>
      {change.direction === "flat"
        ? `Level with ${baselineLabel(period)}`
        : `${change.direction === "up" ? "Up" : "Down"} ${change.amount} on ${baselineLabel(period)}`}
    </p>
  );
}

function Legend({
  items,
}: {
  items: Array<[key: "before" | "now" | "peak", label: string]>;
}) {
  return (
    <figcaption className="wr-legend">
      {items.map(([key, label]) => (
        <span key={key}>
          <i data-key={key} />
          {label}
        </span>
      ))}
    </figcaption>
  );
}

function Tally({
  count,
  label,
  children,
}: {
  count: number;
  label: string;
  children?: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {fmtInt(count)}
        {children ? <small>{children}</small> : null}
      </dd>
    </div>
  );
}
