import { MozAttribution } from "@/client/components/MozAttribution";
import { useState, type ReactNode } from "react";
import { InfoIcon } from "@phosphor-icons/react";
import {
  RESEARCH_SCOPE_DESCRIPTIONS,
  RESEARCH_SCOPE_LABELS,
} from "@/shared/researchScope";
import { fmtInt, Seg, Favicon } from "@/client/components/optic";
import type { getMozBacklinksOverview } from "@/serverFunctions/mozBacklinks";
import { formatRelativeTimestamp } from "../backlinksPageUtils";
import { hostOf, SeenDate } from "../optic/cells";
import {
  GrowthChart,
  monthRange,
  monthYearOf,
  NewLostChart,
  type ChangeGrain,
} from "../optic/Charts";

export type MozOverviewData = Awaited<
  ReturnType<typeof getMozBacklinksOverview>
>;

type MozGrowthMetric = "referringDomains" | "backlinks";

const GROWTH_LABEL: Record<MozGrowthMetric, string> = {
  referringDomains: "Linking domains",
  backlinks: "Linking pages",
};

export const MOZ_DA_HELP =
  "Moz Domain Authority, 0–100: how likely this site is to rank, from the links pointing to it.";
export const MOZ_PA_HELP =
  "Moz Page Authority, 0–100: the same score for one page.";
export const MOZ_SPAM_HELP =
  "Moz Spam Score: the share of sites with similar features that Google penalized or banned. Under 30% is low.";

/**
 * The looked-up site at a glance from Moz's index: its link counts, Moz's
 * authority scores, and a year of growth beside the links won and lost.
 */
export function MozOverviewPanel({ data }: { data: MozOverviewData }) {
  const [metric, setMetric] = useState<MozGrowthMetric>("referringDomains");
  const [grain, setGrain] = useState<ChangeGrain>("links");
  const { metrics, scope } = data;
  const charts = data.trends.length > 0 || data.newLostTrends.length > 0;
  const host = hostOf(`https://${data.target.replace(/^https?:\/\//, "")}`);
  const range = monthRange(data.trends.map((entry) => entry.date));
  const latest = data.newLostTrends.at(-1);
  const page = scope === "exact_url";

  return (
    <section
      className="o-panel o-overview bl-overview o-thick o-cast"
      data-single={data.newLostTrends.length ? undefined : ""}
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
            <MozAttribution />
            <span className="o-hint bl-updated">
              Updated {formatRelativeTimestamp(data.fetchedAt)}
            </span>
          </div>

          <dl className="o-metrics">
            <Metric
              label={page ? "Page Authority" : "Domain Authority"}
              help={page ? MOZ_PA_HELP : MOZ_DA_HELP}
            >
              <Score
                value={page ? metrics.pageAuthority : metrics.domainAuthority}
              />
            </Metric>
            <Metric label="Spam Score" help={MOZ_SPAM_HELP}>
              {metrics.spamScore == null ? (
                <span className="o-v o-nil">–</span>
              ) : (
                <span className="o-v">{Math.round(metrics.spamScore)}%</span>
              )}
            </Metric>
            <Metric label="Linking domains">
              <span className="o-v">{fmtInt(metrics.linkingDomains)}</span>
            </Metric>
            <Metric label="External linking pages">
              <span className="o-v">{fmtInt(metrics.externalLinks)}</span>
            </Metric>
          </dl>
          <dl className="bl-facts">
            <Fact label={page ? "Domain Authority" : "Homepage PA"}>
              {fmtInt(page ? metrics.domainAuthority : metrics.pageAuthority)}
            </Fact>
            <Fact label="Nofollow pages">{fmtInt(metrics.nofollowLinks)}</Fact>
            <Fact label="Lost linking pages">{fmtInt(metrics.lostLinks)}</Fact>
            <Fact label="Last crawled">
              <SeenDate value={metrics.lastCrawled?.slice(0, 10)} />
            </Fact>
          </dl>
          {charts ? null : (
            <p className="bl-scope-note" role="note">
              <InfoIcon aria-hidden />
              <span>
                {data.historyErrorCode
                  ? "Couldn’t load monthly history."
                  : "Moz has no monthly history for this target."}
              </span>
            </p>
          )}
        </div>
        {data.trends.length ? (
          <div className="o-trend-wrap">
            <div className="o-sub-head">
              <h3 className="o-sub-title">
                Growth
                {range ? <span className="o-hint">{range}</span> : null}
              </h3>
              <Seg
                size="sm"
                label="Growth of"
                value={metric}
                onChange={setMetric}
                options={(["referringDomains", "backlinks"] as const).map(
                  (value) => ({ value, label: GROWTH_LABEL[value] }),
                )}
              />
            </div>
            <GrowthChart
              trends={data.trends}
              metric={metric}
              label={`${GROWTH_LABEL[metric]} at the end of each month`}
            />
          </div>
        ) : null}
      </div>
      {data.newLostTrends.length ? (
        <div className="o-serp bl-changes">
          <div className="o-sub-head">
            <h3 className="o-sub-title">Won and lost</h3>
            <Seg
              size="sm"
              label="Count"
              value={grain}
              onChange={setGrain}
              options={[
                { value: "links", label: "Linking pages" },
                { value: "domains", label: "Domains" },
              ]}
            />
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
          <p className="o-hint bl-moz-lag">
            Moz counts a link lost when its crawler next misses it, often weeks
            or months later.
          </p>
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
