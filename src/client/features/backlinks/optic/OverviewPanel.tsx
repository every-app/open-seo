import { useState, type ReactNode } from "react";
import { InfoIcon } from "@phosphor-icons/react";
import {
  RESEARCH_SCOPE_DESCRIPTIONS,
  RESEARCH_SCOPE_LABELS,
  type ResearchScope,
} from "@/shared/researchScope";
import { fmtInt, Seg, Favicon } from "@/client/components/optic";
import type { BacklinksOverviewData } from "../backlinksPageTypes";
import { formatRelativeTimestamp } from "../backlinksPageUtils";
import { hostOf } from "./cells";
import {
  GrowthChart,
  monthRange,
  monthYearOf,
  NewLostChart,
  type ChangeGrain,
  type GrowthMetric,
} from "./Charts";
import { AUTHORITY_HELP } from "./shared";

const GROWTH_LABEL: Record<GrowthMetric, string> = {
  referringDomains: "Referring domains",
  backlinks: "Backlinks",
  rank: "Authority",
};

/**
 * The looked-up site at a glance: how many sites and links point to it, how
 * strong it is, and a year of growth beside the links won and lost each month.
 */
export function OverviewPanel({
  data,
  onLookUpSite,
  onShowBroken,
}: {
  data: BacklinksOverviewData;
  /** Looks up the whole site, for page and subfolder lookups. */
  onLookUpSite: (target: string, scope: ResearchScope) => void;
  /** Opens the top pages with the most broken links first. */
  onShowBroken: () => void;
}) {
  const [metric, setMetric] = useState<GrowthMetric>("referringDomains");
  const [grain, setGrain] = useState<ChangeGrain>("links");
  const { summary, scope } = data;
  // History only exists for a whole host, and only once it has been crawled.
  const wholeSite = scope === "domain" || scope === "subdomains";
  const charts =
    wholeSite && (data.trends.length > 0 || data.newLostTrends.length > 0);
  const host = hostOf(`https://${data.target.replace(/^https?:\/\//, "")}`);
  const range = monthRange(data.trends.map((entry) => entry.date));
  const latest = data.newLostTrends.at(-1);

  return (
    <section
      className="o-panel o-overview bl-overview o-thick o-cast"
      data-single={charts ? undefined : ""}
      aria-labelledby="bl-ov-title"
    >
      <div className="o-ov-main">
        <div className="o-ov-top">
          <div className="o-ov-head">
            <Favicon domain={host} />
            <h2 id="bl-ov-title" title={data.displayTarget}>
              {data.displayTarget}
            </h2>
            <span className="o-tag" title={RESEARCH_SCOPE_DESCRIPTIONS[scope]}>
              {RESEARCH_SCOPE_LABELS[scope]}
            </span>
            <span className="o-grow" />
            <span className="o-hint bl-updated">
              Updated {formatRelativeTimestamp(data.fetchedAt)}
            </span>
          </div>
          <dl className="o-metrics">
            <Metric label="Referring domains">
              <span className="o-v">{fmtInt(summary.referringDomains)}</span>
            </Metric>
            <Metric label="Backlinks">
              <span className="o-v">{fmtInt(summary.backlinks)}</span>
            </Metric>
            <Metric
              label={
                scope === "exact_url" ? "Page authority" : "Domain authority"
              }
              help={
                summary.rank == null && scope === "subfolder"
                  ? "Not available for a subfolder. Look up the whole site for it."
                  : AUTHORITY_HELP
              }
            >
              <Score value={summary.rank} />
            </Metric>
            <Metric
              label="Link spam score"
              help="How spammy the links pointing here look, 0–100. Lower is better."
            >
              <Score value={summary.backlinksSpamScore} />
            </Metric>
          </dl>
          <dl className="bl-facts">
            <Fact label="Linking pages">{fmtInt(summary.referringPages)}</Fact>
            <Fact label="Broken links">
              {summary.brokenBacklinks ? (
                <button
                  type="button"
                  className="bl-fact-link"
                  title="Show the pages with broken links first"
                  onClick={onShowBroken}
                >
                  {fmtInt(summary.brokenBacklinks)}
                </button>
              ) : (
                fmtInt(summary.brokenBacklinks)
              )}
            </Fact>
            <Fact label="Broken pages">{fmtInt(summary.brokenPages)}</Fact>
            <Fact label="Site spam score">
              {summary.targetSpamScore == null ? (
                "–"
              ) : (
                <>
                  {Math.round(summary.targetSpamScore)}
                  <span className="bl-of"> of 100</span>
                </>
              )}
            </Fact>
          </dl>
          {charts ? null : (
            <p className="bl-scope-note" role="note">
              <InfoIcon aria-hidden />
              <span>
                {wholeSite
                  ? "No history for this site yet. Growth and links won and lost show once the crawler has tracked it for a month."
                  : `${scope === "exact_url" ? "Counts are for this one page." : "Counts are for links into this subfolder."} Growth and links won and lost are tracked for whole sites.`}
              </span>
              {wholeSite ? null : (
                <button
                  type="button"
                  className="o-btn o-btn-secondary o-sm"
                  onClick={() => onLookUpSite(host, "subdomains")}
                >
                  Look up {host}
                </button>
              )}
            </p>
          )}
        </div>
        {charts ? (
          <div className="o-trend-wrap">
            <div className="o-sub-head">
              <h3 className="o-sub-title">
                Growth
                {range ? <span className="o-hint">{range}</span> : null}
              </h3>
              {data.trends.length > 0 ? (
                <Seg
                  size="sm"
                  label="Growth of"
                  value={metric}
                  onChange={setMetric}
                  options={(
                    ["referringDomains", "backlinks", "rank"] as const
                  ).map((value) => ({ value, label: GROWTH_LABEL[value] }))}
                />
              ) : null}
            </div>
            <GrowthChart
              trends={data.trends}
              metric={metric}
              label={`${GROWTH_LABEL[metric]} at the end of each month`}
            />
          </div>
        ) : null}
      </div>
      {charts ? (
        <div className="o-serp bl-changes">
          <div className="o-sub-head">
            <h3 className="o-sub-title">Won and lost</h3>
            {data.newLostTrends.length > 0 ? (
              <Seg
                size="sm"
                label="Count"
                value={grain}
                onChange={setGrain}
                options={[
                  { value: "links", label: "Links" },
                  { value: "domains", label: "Domains" },
                ]}
              />
            ) : null}
          </div>
          {latest ? (
            <p className="bl-latest">
              <span className="o-hint">{monthYearOf(latest.date)}</span>
              <span className="bl-won-text">
                <i className="bl-key bl-won" aria-hidden />+
                {fmtInt(
                  (grain === "links"
                    ? latest.newBacklinks
                    : latest.newReferringDomains) ?? 0,
                )}{" "}
                won
              </span>
              <span className="bl-lost-text">
                <i className="bl-key bl-lost" aria-hidden />−
                {fmtInt(
                  (grain === "links"
                    ? latest.lostBacklinks
                    : latest.lostReferringDomains) ?? 0,
                )}{" "}
                lost
              </span>
            </p>
          ) : null}
          <NewLostChart rows={data.newLostTrends} grain={grain} />
        </div>
      ) : null}
    </section>
  );
}

function Metric({
  label,
  help,
  children,
}: {
  label: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <div className="o-metric">
      <dt title={help}>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** A 0–100 score, with its scale beside it. */
function Score({ value }: { value: number | null }) {
  if (value == null) return <span className="o-v o-nil">–</span>;
  return (
    <>
      <span className="o-v">{Math.round(value)}</span>
      <span className="o-u">of 100</span>
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className="o-tnum">{children}</dd>
    </div>
  );
}
