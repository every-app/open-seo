import { useState, type ReactNode } from "react";
import { InfoIcon } from "@phosphor-icons/react";
import {
  RESEARCH_SCOPE_DESCRIPTIONS,
  RESEARCH_SCOPE_LABELS,
  type ResearchScope,
} from "@/shared/researchScope";
import { fmtInt, Seg, Favicon } from "@/client/components/optic";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/client/components/ui/tooltip";
import type { BacklinksOverviewData } from "../backlinksPageTypes";
import { formatRelativeTimestamp } from "../backlinksPageUtils";
import { hostOf } from "./cells";
import {
  GrowthPanel,
  monthYearOf,
  NewLostChart,
  type ChangeGrain,
} from "./Charts";
import { AUTHORITY_HELP } from "./shared";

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
  const { summary, scope } = data;
  const wholeSite = scope === "domain" || scope === "subdomains";
  const host = hostOf(`https://${data.target.replace(/^https?:\/\//, "")}`);
  return (
    <BacklinksOverview
      data={data}
      linkUnit="links"
      referringDomains={summary.referringDomains}
      linkCount={summary.backlinks}
      authority={summary.rank}
      authorityHelp={
        summary.rank == null && scope === "subfolder"
          ? "Not available for a subfolder. Look up the whole site for it."
          : AUTHORITY_HELP
      }
      spamLabel="Link spam score"
      spamHelp="How spammy the links pointing here look, 0–100. Lower is better."
      spam={<Score value={summary.backlinksSpamScore} />}
      historyNote={
        <>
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
        </>
      }
    >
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
    </BacklinksOverview>
  );
}

/** Both sources use the same metric order, chart controls and empty state. */
export function BacklinksOverview({
  data,
  linkUnit,
  referringDomains,
  linkCount,
  authority,
  authorityHelp,
  spamLabel,
  spamHelp,
  spam,
  attribution,
  historyNote,
  children,
}: {
  data: Omit<BacklinksOverviewData, "summary">;
  linkUnit: "links" | "pages";
  referringDomains: number | null;
  linkCount: number | null;
  authority: number | null;
  authorityHelp: string;
  spamLabel: string;
  spamHelp: string;
  spam: ReactNode;
  attribution?: ReactNode;
  historyNote: ReactNode;
  children: ReactNode;
}) {
  const [grain, setGrain] = useState<ChangeGrain>("links");
  const { scope } = data;
  const host = hostOf(`https://${data.target.replace(/^https?:\/\//, "")}`);
  const pages = linkUnit === "pages";
  const latest = data.newLostTrends.at(-1);

  return (
    <section
      className="o-panel o-overview bl-overview o-thick o-cast"
      data-single={latest ? undefined : ""}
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
            {attribution}
            <span className="o-hint bl-updated">
              Updated {formatRelativeTimestamp(data.fetchedAt)}
            </span>
          </div>
          <dl className="o-metrics">
            <Metric label="Referring domains">
              <span className="o-v">{fmtInt(referringDomains)}</span>
            </Metric>
            <Metric label={<LinkCountLabel pages={pages} />}>
              <span className="o-v">{fmtInt(linkCount)}</span>
            </Metric>
            <Metric
              label={
                scope === "exact_url" ? "Page authority" : "Domain authority"
              }
              help={authorityHelp}
            >
              <Score value={authority} />
            </Metric>
            <Metric label={spamLabel} help={spamHelp}>
              {spam}
            </Metric>
          </dl>
          <dl className="bl-facts">{children}</dl>
          {data.trends.length || latest ? null : (
            <p className="bl-scope-note" role="note">
              <InfoIcon aria-hidden />
              {historyNote}
            </p>
          )}
        </div>
        {data.trends.length ? (
          <GrowthPanel
            trends={data.trends}
            linkLabel={pages ? "Linking pages" : "Backlinks"}
          />
        ) : null}
      </div>
      {latest ? (
        <div className="o-serp bl-changes">
          <div className="o-sub-head">
            <h3
              className="o-sub-title"
              title="A crawl may detect a lost link weeks or months after its removal."
            >
              Won and lost
            </h3>
            <Seg
              size="sm"
              label="Count"
              value={grain}
              onChange={setGrain}
              options={[
                { value: "links", label: pages ? "Pages" : "Links" },
                { value: "domains", label: "Domains" },
              ]}
            />
          </div>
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
          <NewLostChart
            rows={data.newLostTrends}
            grain={grain}
            linkUnit={linkUnit}
          />
        </div>
      ) : null}
    </section>
  );
}

enum HelpState {
  Closed,
  Preview,
  Pressed,
}

function LinkCountLabel({ pages }: { pages: boolean }) {
  const label = pages ? "External linking pages" : "Backlinks";
  const help =
    "Three links from the same external page count as one linking page and three backlinks.";
  const [state, setState] = useState(HelpState.Closed);
  const pressed = state === HelpState.Pressed;
  return (
    <span className="bl-help-label">
      {label}
      <Tooltip
        open={state !== HelpState.Closed}
        onOpenChange={(next, { reason }) => {
          // Keep an explicit click or tap open through mouseleave.
          if (pressed && reason === "trigger-hover") return;
          setState(next ? HelpState.Preview : HelpState.Closed);
        }}
      >
        <TooltipTrigger
          aria-label={`About ${label.toLowerCase()}`}
          aria-description={help}
          delay={300}
          closeOnClick={false}
          onClick={() =>
            setState(pressed ? HelpState.Closed : HelpState.Pressed)
          }
        >
          <InfoIcon aria-hidden />
        </TooltipTrigger>
        <TooltipContent role="tooltip">{help}</TooltipContent>
      </Tooltip>
    </span>
  );
}

function Metric({
  label,
  help,
  children,
}: {
  label: ReactNode;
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

export function Fact({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className="o-tnum">{children}</dd>
    </div>
  );
}
