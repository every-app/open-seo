import type { ReactNode } from "react";
import {
  InfoIcon,
  ArrowClockwiseIcon,
  MagnifyingGlassIcon,
  WarningIcon,
  UsersIcon,
} from "@phosphor-icons/react";
import { fmtInt, SectionMessage, Spinner } from "@/client/components/optic";
import {
  TrendChart,
  trendRange,
} from "@/client/features/keywords/optic/TrendChart";
import { formatPlatformLabel } from "@/client/features/ai-search/platformLabels";
import { RESEARCH_SCOPE_LABELS } from "@/shared/researchScope";
import type { BrandLookupResult } from "@/types/schemas/ai-search";
import { BrandLookupCitations } from "./BrandLookupCitationsCard";
import {
  BrandLookupShareOfVoice,
  sharePercent,
} from "./BrandLookupShareOfVoice";
import { DomainLevelBadge } from "./DomainLevelBadge";
import { ago, ModelIcon } from "./marks";

const DOMAIN_LEVEL_TIP =
  "AI search providers report mentions per domain, not per page. This number covers the whole domain; the cited pages below are limited to your scope.";

type Platform = BrandLookupResult["perPlatform"][number];

/**
 * A lookup's results, summary first: how often AI answers cite the brand, the
 * demand behind those answers, and its share against competitors. The prompts
 * and pages that cite it follow.
 */
export function BrandLookupResults({
  result,
  projectId,
  onAddCompetitors,
  onRetry,
  retrying,
  onSearchAgain,
}: {
  result: BrandLookupResult;
  projectId: string;
  /** Opens the competitors field in the search bar. */
  onAddCompetitors: () => void;
  onRetry: () => void;
  retrying: boolean;
  /** Focuses the search bar. */
  onSearchAgain: () => void;
}) {
  if (!result.hasData) {
    const failed = result.perPlatform.filter((p) => p.status === "error");
    const allFailed =
      result.perPlatform.length > 0 &&
      failed.length === result.perPlatform.length;
    return (
      <section className="o-panel o-thick o-cast">
        {allFailed ? (
          <SectionMessage
            icon={WarningIcon}
            tone="warn"
            title="AI mention data isn't available right now"
            actions={
              <button
                type="button"
                className="o-btn o-btn-secondary o-sm"
                onClick={onRetry}
                disabled={retrying}
              >
                {retrying ? (
                  <Spinner size="xs" />
                ) : (
                  <ArrowClockwiseIcon aria-hidden />
                )}
                Try again
              </button>
            }
          >
            We couldn&apos;t reach ChatGPT or Google AI Overview data for{" "}
            {result.resolvedTarget}. Try again in a few minutes.
          </SectionMessage>
        ) : (
          <SectionMessage
            icon={InfoIcon}
            title={`No AI mentions found for ${result.resolvedTarget}`}
            actions={
              <button
                type="button"
                className="o-btn o-btn-secondary o-sm"
                onClick={onSearchAgain}
              >
                <MagnifyingGlassIcon aria-hidden />
                Look up another brand
              </button>
            }
          >
            {failed.length > 0
              ? `${failed.map((p) => formatPlatformLabel(p.platform)).join(" and ")} ${failed.length === 1 ? "was" : "were"} unavailable, so some mentions may be missing.`
              : "Neither ChatGPT nor Google AI Overview cites it in the answers the provider samples."}
          </SectionMessage>
        )}
      </section>
    );
  }

  return (
    <>
      <Overview result={result} onAddCompetitors={onAddCompetitors} />
      <BrandLookupCitations result={result} projectId={projectId} />
    </>
  );
}

function Overview({
  result,
  onAddCompetitors,
}: {
  result: BrandLookupResult;
  onAddCompetitors: () => void;
}) {
  const sov = result.shareOfVoice;
  const target = sov?.entries.find((entry) => entry.isTarget) ?? null;
  const rank = target && sov ? sov.entries.indexOf(target) + 1 : null;
  const trend = result.monthlyVolume.map((entry) => ({
    year: entry.year,
    month: entry.month,
    searchVolume: entry.volume ?? 0,
  }));
  const range = trendRange(trend);
  const domainLevel = result.aggregatesAreDomainLevel;

  return (
    <section
      className="o-panel bl-overview o-thick o-cast"
      aria-labelledby="bl-title"
    >
      <div className="bl-ov-main">
        <div className="o-ov-top">
          <div className="o-ov-head">
            <h2 id="bl-title" title={result.resolvedTarget}>
              {result.resolvedTarget}
            </h2>
            <span className="o-tag">
              {result.detectedTargetType === "domain" ? "Domain" : "Brand name"}
              {result.scope ? (
                <>
                  <span className="bl-tag-sep" aria-hidden>
                    ·
                  </span>
                  {RESEARCH_SCOPE_LABELS[result.scope]}
                </>
              ) : null}
            </span>
            {domainLevel ? (
              <DomainLevelBadge tooltip={DOMAIN_LEVEL_TIP} />
            ) : null}
            <span className="o-grow" />
            <span className="pe-when">
              Updated {ago(new Date(result.fetchedAt).getTime())}
            </span>
          </div>
          <dl className="o-metrics">
            <Metric
              label="AI mentions"
              help="AI answers that mention the brand or cite its website."
              value={result.totalMentions}
              split={result.perPlatform.map((p) => ({
                platform: p,
                value: p.mentions,
              }))}
            />
            <Metric
              label="AI search volume"
              help="Estimated monthly searches for prompts where the brand appears in AI answers."
              value={result.totalAiSearchVolume}
              split={result.perPlatform.map((p) => ({
                platform: p,
                value: p.aiSearchVolume,
              }))}
            />
            {target && sov ? (
              <div className="o-metric">
                <dt>Share of voice</dt>
                <dd>
                  <span
                    className={target.sharePct == null ? "o-v o-nil" : "o-v"}
                  >
                    {target.sharePct == null
                      ? "–"
                      : sharePercent(target.sharePct)}
                  </span>
                </dd>
                <p className="bl-split">
                  {rank === 1
                    ? `Leads ${sov.entries.length - 1} ${sov.entries.length === 2 ? "competitor" : "competitors"}`
                    : `${ordinal(rank ?? 0)} of ${sov.entries.length}, behind ${sov.entries[0]?.label}`}
                </p>
              </div>
            ) : null}
          </dl>
        </div>
        <div className="o-trend-wrap">
          <div className="o-sub-head">
            <h3 className="o-sub-title">
              Search demand by month
              {range ? <span className="o-hint">{range}</span> : null}
            </h3>
          </div>
          {trend.length > 0 ? (
            <TrendChart
              trend={trend}
              label={`Monthly searches for prompts whose answers cite ${result.resolvedTarget}`}
            />
          ) : (
            <div className="o-chart-empty">No monthly data for this lookup</div>
          )}
          <p className="bl-trend-note">
            Monthly searches for the sampled prompts whose AI answers cite{" "}
            {result.resolvedTarget}.
          </p>
        </div>
      </div>
      <aside className="bl-ov-side" aria-label="Share of voice">
        {sov ? (
          <BrandLookupShareOfVoice
            shareOfVoice={sov}
            isDomainLevel={domainLevel}
          />
        ) : (
          <CompareInvite onAdd={onAddCompetitors} />
        )}
      </aside>
    </section>
  );
}

function Metric({
  label,
  help,
  value,
  split,
}: {
  label: string;
  help: string;
  value: number | null;
  split: { platform: Platform; value: number | null }[];
}) {
  return (
    <div className="o-metric">
      <dt title={help}>{label}</dt>
      <dd>
        <span className={value == null ? "o-v o-nil" : "o-v"}>
          {fmtInt(value)}
        </span>
      </dd>
      <p className="bl-split">
        {split.map(({ platform, value: part }) => (
          <span
            key={platform.platform}
            title={
              platform.platform === "chat_gpt"
                ? "ChatGPT data covers US English only."
                : undefined
            }
          >
            <ModelIcon k={platform.platform} />
            {platform.platform === "chat_gpt" ? "ChatGPT" : "Google"}{" "}
            {platform.status === "error" ? (
              <em className="bl-bad">unavailable</em>
            ) : (
              <b className="o-tnum">{fmtInt(part)}</b>
            )}
          </span>
        ))}
      </p>
    </div>
  );
}

function CompareInvite({ onAdd }: { onAdd: () => void }): ReactNode {
  return (
    <div className="bl-invite">
      <span className="bl-invite-ic">
        <UsersIcon aria-hidden />
      </span>
      <h3>Compare with competitors</h3>
      <p>
        Add up to five brands or domains to see your share of AI mentions next
        to theirs.
      </p>
      <button
        type="button"
        className="o-btn o-btn-secondary o-sm"
        onClick={onAdd}
      >
        Add competitors
      </button>
    </div>
  );
}

function ordinal(n: number) {
  const suffix =
    n % 100 >= 11 && n % 100 <= 13
      ? "th"
      : (({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ??
        "th");
  return `${n}${suffix}`;
}
