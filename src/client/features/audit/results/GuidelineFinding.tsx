import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { RULES_BY_ID } from "@/shared/guidelines/catalog";
import { conflictNote } from "@/shared/guidelines/engine-verdicts";
import type { GuidelineResultRow } from "./GuidelineEvaluationItem";
import {
  findingKind,
  parseClusterEvidence,
  type FindingKind,
} from "./guideline-view-model";

/** A rule's severity as a dot: red, amber, then two greys. */
export function SeverityDot({
  severity,
}: {
  severity: GuidelineResultRow["severity"];
}) {
  return (
    <i
      className="fk-gl-dot"
      data-sev={severity}
      title={`${severity} severity`}
    />
  );
}

// "Warning" is outlined, so it does not read as the filled "Revise" verdict
// beside it; "Unconfirmed" is dashed, because it is a lead and not a verdict.
const KIND_LABEL: Record<FindingKind, string> = {
  site: "Fails · site pattern",
  fail: "Fails",
  unconfirmed: "Unconfirmed",
  conflict: "Engines disagree",
  warning: "Warning",
};

const KIND_HINT: Partial<Record<FindingKind, string>> = {
  site: "This page is one of a cluster the site judge failed.",
  unconfirmed:
    "A lead, not a verdict: no judge quoted the page for it, so it cannot block the page.",
};

/**
 * The pipeline's own words for a downgraded failure. The kind badge and hint
 * already say it, so repeating it under every lead is noise.
 */
function isStandardDowngrade(reason: string): boolean {
  return /^(Flagged by the decision model; no second judge has confirmed it\.|Flagged by the judge without a quote from the page; confirm before acting\.)$/.test(
    reason,
  );
}

/** One rule the page (or site) did not pass: what, why, where, and the fix. */
export function GuidelineFinding({
  finding,
  compact = false,
}: {
  finding: GuidelineResultRow;
  /** In the by-rule view the rule, its fix and its source are the heading. */
  compact?: boolean;
}) {
  const rule = RULES_BY_ID.get(finding.ruleId);
  const kind = findingKind(finding);
  const { clusterIds, clusterLines, rest } = parseClusterEvidence(
    finding.evidence,
  );
  const quote = kind === "site" ? null : rest;
  // Where the engines disagree, the note says what each one says.
  const hint =
    kind === "conflict" ? conflictNote(finding.ruleId) : KIND_HINT[kind];

  return (
    <div className="fk-gl-finding">
      <div className="fk-gl-finding-head">
        {!compact && (
          <>
            <SeverityDot severity={finding.severity} />
            <b>{rule?.name ?? finding.ruleId}</b>
            <span className="fk-gl-id">{finding.ruleId}</span>
          </>
        )}
        <span className="o-ws-tag fk-gl-kind" data-kind={kind}>
          {KIND_LABEL[kind]}
        </span>
        {!compact && (
          <span className="fk-gl-small capitalize">{finding.severity}</span>
        )}
      </div>

      {hint && <p className="fk-gl-small">{hint}</p>}
      {finding.reason && !isStandardDowngrade(finding.reason) && (
        <p>{finding.reason}</p>
      )}

      {clusterIds.length > 0 && (
        <ul className="fk-gl-box fk-gl-small">
          {clusterLines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {kind === "site" && finding.evidence && (
        <p className="fk-gl-small">{finding.evidence}</p>
      )}
      {quote && <blockquote className="fk-gl-quote">{quote}</blockquote>}

      {!compact && finding.remediation && (
        <p>
          <b>How to fix: </b>
          {finding.remediation}
        </p>
      )}

      {!compact && rule && <WhatTheGuidelinesSay ruleId={rule.id} />}
    </div>
  );
}

const ENGINE_LABEL = { google: "Google", bing: "Bing" } as const;

/**
 * The rule's official quotes and sources, one per engine that states it,
 * folded away until asked for.
 */
export function WhatTheGuidelinesSay({ ruleId }: { ruleId: string }) {
  const rule = RULES_BY_ID.get(ruleId);
  const sources = rule?.sources.filter(
    (source) => source.official_quote || source.source_url,
  );
  if (!rule || !sources?.length) return null;
  const engines = rule.engines.map((engine) => ENGINE_LABEL[engine]);
  return (
    <details className="fk-gl-small max-w-prose">
      <summary>
        What {engines.join(" and ")} {engines.length > 1 ? "say" : "says"}
      </summary>
      <div className="fk-gl-sources">
        {sources.map((source) => (
          <div
            key={`${source.engine}:${source.source_url}`}
            className="flex flex-col gap-1"
          >
            {source.official_quote && (
              <p>
                {sources.length > 1 && <b>{ENGINE_LABEL[source.engine]}: </b>}
                &ldquo;{source.official_quote}&rdquo;
              </p>
            )}
            {source.source_url && (
              <a href={source.source_url} target="_blank" rel="noreferrer">
                {ENGINE_LABEL[source.engine]} source
                <ArrowSquareOutIcon aria-hidden />
              </a>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}
