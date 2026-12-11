import { WarningIcon, InfoIcon } from "@phosphor-icons/react";
import { CountryFlag } from "@/client/components/CountryFlag";
import { fmtInt, Favicon } from "@/client/components/optic";
import type { DomainOverview } from "@/client/features/domain/hooks/useDomainOverviewQuery";
import { LOCATION_OPTIONS } from "@/shared/keyword-locations";
import {
  RESEARCH_SCOPE_DESCRIPTIONS,
  RESEARCH_SCOPE_LABELS,
  type ResearchScope,
} from "@/shared/researchScope";
import { SCOPE_ICONS } from "./ScopePicker";

const SCOPE_COVERAGE: Record<ResearchScope, string> = {
  subdomains: "the domain and its subdomains",
  domain: "this hostname, without subdomains",
  subfolder: "this folder and the pages under it",
  exact_url: "this one page",
};

/**
 * The site in focus: what the lookup covers, in which market, and its two
 * numbers. Domain-wide numbers say so when the tables below are narrower.
 */
export function DomainSummary({
  overview,
  locationCode,
}: {
  overview: DomainOverview;
  locationCode: number;
}) {
  const country = LOCATION_OPTIONS.find((o) => o.code === locationCode);
  const ScopeIcon = SCOPE_ICONS[overview.scope];
  // domain_rank_overview can't be narrowed: its numbers always cover the
  // hostname plus subdomains.
  const domainWide = overview.scope !== "subdomains";

  return (
    <section
      className="o-panel o-thick o-cast o-dom-summary"
      aria-labelledby="dom-title"
    >
      <div className="o-ov-head">
        <Favicon domain={overview.domain} />
        <h2 id="dom-title" title={overview.displayTarget}>
          {overview.displayTarget}
        </h2>
        <span className="o-dom-tags">
          <span
            className="o-tag"
            title={RESEARCH_SCOPE_DESCRIPTIONS[overview.scope]}
          >
            <ScopeIcon aria-hidden />
            {RESEARCH_SCOPE_LABELS[overview.scope]}
          </span>
          {country ? (
            <span className="o-tag">
              <CountryFlag locationCode={country.code} />
              {country.label}
            </span>
          ) : null}
        </span>
      </div>
      {overview.hasData ? (
        <>
          <dl className="o-metrics">
            <div className="o-metric">
              <dt>Organic traffic</dt>
              <dd>
                <span className="o-v">{fmtInt(overview.organicTraffic)}</span>
                <span className="o-u">visits a month</span>
              </dd>
            </div>
            <div className="o-metric">
              <dt>Organic keywords</dt>
              <dd>
                <span className="o-v">{fmtInt(overview.organicKeywords)}</span>
              </dd>
            </div>
          </dl>
          {domainWide ? (
            <p className="o-dom-note">
              <InfoIcon aria-hidden />
              <span>
                These numbers cover all of {overview.domain}, including
                subdomains. The tables below cover{" "}
                {SCOPE_COVERAGE[overview.scope]}.
              </span>
            </p>
          ) : null}
        </>
      ) : (
        <p className="o-notice" role="status">
          <WarningIcon aria-hidden />
          <span>
            Not enough search data for {overview.displayTarget} in{" "}
            {country?.label ?? "this country"} yet.
          </span>
        </p>
      )}
    </section>
  );
}
