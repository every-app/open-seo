import { Fragment, useMemo, type ReactNode } from "react";
import { cssVars, fmtInt } from "@/client/components/optic";
import type {
  AuditLighthouseRow,
  AuditResultsData,
} from "@/client/features/audit/results/types";
import { isLighthouseFailure } from "@/client/features/audit/results/AuditResultsTableFilterLogic";
import {
  severityCounts,
  type IssueGroup,
} from "@/client/features/audit/results/issueData";
import {
  fmtDuration,
  fmtMs,
  scoreBand,
  SEVERITIES,
  SEVERITY_META,
} from "@/client/features/audit/display";
import { parseDbTimestamp } from "@/client/lib/db-timestamp";

/* ═══════════════ Overview ═══════════════ */

function useLighthouseAverages(lighthouse: AuditLighthouseRow[]) {
  return useMemo(() => {
    const ok = lighthouse.filter((row) => !isLighthouseFailure(row));
    const average = (
      key: "performanceScore" | "seoScore" | "accessibilityScore",
    ) => {
      const values = ok
        .map((row) => row[key])
        .filter((value): value is number => value != null);
      if (values.length === 0) return null;
      return Math.round(
        values.reduce((sum, value) => sum + value, 0) / values.length,
      );
    };
    return {
      checks: lighthouse.length,
      failed: lighthouse.length - ok.length,
      performance: average("performanceScore"),
      accessibility: average("accessibilityScore"),
      seo: average("seoScore"),
    };
  }, [lighthouse]);
}

const BAND_WORD = { good: "Good", fair: "Needs work", poor: "Poor" } as const;

function ScoreMetric({
  label,
  score,
}: {
  label: string;
  score: number | null;
}) {
  const band = scoreBand(score);
  return (
    <div className="o-metric">
      <dt>{label}</dt>
      <dd>
        <span className={score == null ? "o-v o-nil" : "o-v"}>
          {score ?? "–"}
        </span>
        {band ? (
          <span className="o-band-word" data-band={band}>
            {BAND_WORD[band]}
          </span>
        ) : null}
      </dd>
    </div>
  );
}

export function Overview({
  data,
  groups,
}: {
  data: AuditResultsData;
  groups: IssueGroup[];
}) {
  const { audit } = data;
  const counts = severityCounts(groups);
  const lighthouse = useLighthouseAverages(data.lighthouse);
  const took =
    audit.completedAt != null
      ? parseDbTimestamp(audit.completedAt).getTime() -
        parseDbTimestamp(audit.startedAt).getTime()
      : null;
  const excludePaths = audit.config.excludePaths ?? [];
  const includedPaths = audit.config.includedPaths;
  const facts: ReactNode[] = [
    <span key="url" className="o-ov-url" title={audit.startUrl}>
      {audit.startUrl}
    </span>,
    `${fmtInt(audit.config.maxPages)}-page limit`,
    took != null && took > 0 ? `took ${fmtDuration(took)}` : null,
    audit.config.renderJavaScript ? "JavaScript rendered" : null,
    lighthouse.checks > 0 ? (
      <span key="lh">
        Lighthouse scores average{" "}
        {fmtInt(lighthouse.checks - lighthouse.failed)} checks
        {lighthouse.failed > 0 ? (
          <span className="o-bad-text">
            {" "}
            ({fmtInt(lighthouse.failed)} failed)
          </span>
        ) : null}
      </span>
    ) : null,
    excludePaths.length > 0 ? (
      <span key="skip">
        Skipped{" "}
        {excludePaths.map((path, index) => (
          <Fragment key={path}>
            {index > 0 ? ", " : null}
            <code>{path}</code>
          </Fragment>
        ))}
        , so orphan pages weren't checked
      </span>
    ) : null,
    includedPaths.length > 0 ? (
      <span key="keep">
        Kept to{" "}
        {includedPaths.map((path, index) => (
          <Fragment key={path}>
            {index > 0 ? ", " : null}
            <code>{path}</code>
          </Fragment>
        ))}
      </span>
    ) : null,
  ].filter(Boolean);

  return (
    <section className="o-panel o-thick o-cast o-audit-ov" aria-label="Summary">
      <div className="o-ov-row">
        <dl className="o-metrics">
          <div className="o-metric">
            <dt>Issues</dt>
            <dd>
              <span className="o-v">{fmtInt(data.issueCount)}</span>
              <span className="o-u">
                on {fmtInt(data.pageCount)}{" "}
                {data.pageCount === 1 ? "page" : "pages"} crawled
              </span>
            </dd>
          </div>
          <div className="o-metric">
            <dt>Average response</dt>
            <dd>
              <span className="o-v">
                {data.pageCount > 0 ? fmtMs(data.averageResponseMs) : "–"}
              </span>
            </dd>
          </div>
          {lighthouse.checks > 0 ? (
            <>
              <ScoreMetric label="Performance" score={lighthouse.performance} />
              <ScoreMetric label="SEO" score={lighthouse.seo} />
              <ScoreMetric
                label="Accessibility"
                score={lighthouse.accessibility}
              />
            </>
          ) : null}
        </dl>
      </div>
      <SeverityMix counts={counts} total={data.issueCount} />
      <p className="o-ov-foot">
        <span className="o-ov-facts">
          {facts.map((fact, index) => (
            <span key={index} className="o-ov-fact">
              {fact}
            </span>
          ))}
        </span>
      </p>
    </section>
  );
}

/** One bar split by severity, and a legend that always names all three. */
function SeverityMix({
  counts,
  total,
}: {
  counts: Record<"critical" | "warning" | "info", number>;
  total: number;
}) {
  return (
    <div className="o-mix">
      <div className="o-mix-bar" aria-hidden>
        {total === 0 ? (
          <i className="o-mix-none" />
        ) : (
          SEVERITIES.map((severity) =>
            counts[severity] > 0 ? (
              <i
                key={severity}
                style={{
                  ...cssVars({ "--c": SEVERITY_META[severity].color }),
                  flexGrow: counts[severity],
                }}
              />
            ) : null,
          )
        )}
      </div>
      <ul className="o-mix-legend">
        {SEVERITIES.map((severity) => (
          <li
            key={severity}
            data-zero={counts[severity] === 0 ? "" : undefined}
            style={cssVars({ "--c": SEVERITY_META[severity].color })}
          >
            <i className="o-dot" aria-hidden />
            <b className="o-tnum">{fmtInt(counts[severity])}</b>
            {counts[severity] === 1
              ? SEVERITY_META[severity].label.toLowerCase()
              : SEVERITY_META[severity].plural.toLowerCase()}
          </li>
        ))}
      </ul>
    </div>
  );
}
