import { WarningIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { formatLocationLabel } from "@/shared/keyword-locations";
import type { KeywordResearchRow } from "@/types/keywords";
import type { KeywordResearchControllerState } from "@/client/features/keywords/page/types";
import {
  competitionLabel,
  cssVars,
  difficultyBand,
  fmtDecimal,
  fmtInt,
  intentColor,
  INTENT_LABEL,
} from "@/client/components/optic";
import { SerpColumn } from "./SerpColumn";
import { TrendChart, trendRange } from "./TrendChart";
import { normalizeKeyword } from "@/shared/keyword-text";
import { formatUsd } from "@/client/lib/money";
import { useMoney } from "@/client/lib/useMoney";

/**
 * The keyword in focus: its numbers, a year of monthly searches, and who
 * ranks for it. It follows the row picked in the table.
 */
export function OverviewPanel({
  controller,
  keyword,
  onResearch,
}: {
  controller: KeywordResearchControllerState;
  keyword: KeywordResearchRow;
  /** Opens the keyword as its own search. */
  onResearch: (keyword: string) => void;
}) {
  const money = useMoney();
  const band = difficultyBand(keyword.keywordDifficulty);
  const competition = competitionLabel(keyword.competition);
  const isSeed =
    normalizeKeyword(keyword.keyword) ===
    normalizeKeyword(controller.searchedKeyword);
  const range = trendRange(keyword.trend);
  const area = controller.locationName
    ? formatLocationLabel(controller.locationName)
    : null;

  return (
    <section
      className="o-panel o-overview o-thick o-cast"
      aria-labelledby="kw-title"
    >
      <div className="o-ov-main">
        <div className="o-ov-top">
          <div className="o-ov-head">
            <h2 id="kw-title" title={keyword.keyword}>
              {keyword.keyword}
            </h2>
            {keyword.intent !== "unknown" ? (
              <span className="o-tag">
                <i
                  className="o-dot"
                  style={cssVars({ "--c": intentColor(keyword.intent) })}
                />
                {INTENT_LABEL[keyword.intent]}
              </span>
            ) : null}
            <span className="o-grow" />
            {isSeed ? null : (
              <button
                type="button"
                className="o-btn o-btn-quiet o-sm"
                onClick={() => onResearch(keyword.keyword)}
                title="Research this keyword in a new tab"
              >
                <MagnifyingGlassIcon aria-hidden />
                Research this keyword
              </button>
            )}
          </div>
          {controller.showApproximateMatchNotice &&
          controller.rows[0]?.keyword === keyword.keyword ? (
            <p className="o-notice" role="status">
              <WarningIcon aria-hidden />
              <span>
                No exact match for “{controller.searchedKeyword}”. These are the
                closest related keywords.
              </span>
            </p>
          ) : null}
          <dl
            className="o-metrics"
            ref={controller.firstResultRef}
            data-result="overview"
          >
            <Metric
              label={area ? `Monthly volume in ${area}` : "Monthly volume"}
            >
              <span className="o-v">{fmtInt(keyword.searchVolume)}</span>
            </Metric>
            <Metric label="Keyword difficulty">
              {keyword.keywordDifficulty == null || !band ? (
                <span
                  className="o-v o-nil"
                  title="Not available for this keyword or country"
                >
                  –
                </span>
              ) : (
                <>
                  <span className="o-v">{keyword.keywordDifficulty}</span>
                  <span
                    className="o-band-word"
                    style={cssVars({
                      "--c": band.color,
                      "--c-text": band.text,
                    })}
                  >
                    {band.label}
                  </span>
                </>
              )}
            </Metric>
            <Metric label="Cost per click">
              <span className={keyword.cpc == null ? "o-v o-nil" : "o-v"}>
                {formatUsd(keyword.cpc, money)}
              </span>
            </Metric>
            <Metric label="Competition">
              <span
                className={keyword.competition == null ? "o-v o-nil" : "o-v"}
              >
                {fmtDecimal(keyword.competition)}
              </span>
              {competition ? <span className="o-u">{competition}</span> : null}
            </Metric>
          </dl>
        </div>
        <div className="o-trend-wrap">
          <div className="o-sub-head">
            <h3 className="o-sub-title">
              Monthly searches
              {range ? <span className="o-hint">{range}</span> : null}
            </h3>
          </div>
          <TrendChart
            trend={keyword.trend}
            label={`Monthly searches for ${keyword.keyword}`}
          />
        </div>
      </div>
      <SerpColumn controller={controller} />
    </section>
  );
}

function Metric({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="o-metric">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
