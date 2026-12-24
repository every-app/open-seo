import { useReadOnly } from "@/client/features/team/readOnly";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  WarningIcon,
  CheckCircleIcon,
  GlobeIcon,
  ScanIcon,
} from "@phosphor-icons/react";
import { AuditStatus } from "@/shared/audit-status";
import { AUDIT_ISSUE_TYPES } from "@/shared/audit-issues";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { cssVars, fmtInt, Spinner } from "@/client/components/optic";
import { startAudit } from "@/serverFunctions/audit";
import type { DashboardAuditSummary } from "@/server/features/dashboard/services/DashboardService";
import {
  DashPanel,
  formatDay,
  MetaParts,
  PanelError,
  PanelLink,
} from "./parts";

// Plain string-keyed view of the registry: issue types from the DB are not
// statically guaranteed to be registry keys.
const issueTitles: Record<string, string | undefined> = Object.fromEntries(
  Object.entries(AUDIT_ISSUE_TYPES).map(([key, value]) => [key, value.title]),
);

const SEVERITY = {
  critical: { label: "Critical", color: "var(--o-bad)" },
  warning: { label: "Warning", color: "var(--o-warn)" },
  info: { label: "Info", color: "var(--o-info)" },
} as const;

const icon = <GlobeIcon className="o-dash-src-ic" aria-hidden />;

/**
 * The latest site audit: its worst issues and how many pages each touches,
 * live progress while a scan runs, or the button that starts the first one.
 */
export function SiteHealthPanel({
  projectId,
  domain,
  audit,
  error,
  retrying,
  onRetry,
}: {
  projectId: string;
  domain: string | null;
  audit: DashboardAuditSummary | null;
  /** The overview failed to load; shown in place of the audit. */
  error: unknown;
  retrying: boolean;
  onRetry: () => void;
}) {
  const readOnly = useReadOnly();
  const queryClient = useQueryClient();
  const scan = useMutation({
    mutationFn: () =>
      startAudit({
        data: {
          projectId,
          startUrl: `https://${domain}`,
          maxPages: 50,
          renderJavaScript: true,
        },
      }),
    onSuccess: () =>
      void queryClient.invalidateQueries({
        queryKey: ["dashboardOverview", projectId],
      }),
    meta: { errorToast: false },
  });

  if (error && !audit)
    return (
      <DashPanel id="health" title="Site health" icon={icon}>
        <PanelError
          title="Couldn't load site health"
          error={error}
          icon={WarningIcon}
          retrying={retrying}
          onRetry={onRetry}
        />
      </DashPanel>
    );

  if (!audit && readOnly)
    return (
      <DashPanel id="health" title="Site health" icon={icon}>
        <div className="o-msg o-dash-fill">
          <h3>No site audits yet</h3>
        </div>
      </DashPanel>
    );

  if (!audit)
    return (
      <DashPanel id="health" title="Site health" icon={icon}>
        <div className="o-msg o-dash-fill">
          <span className="o-ic">
            <ScanIcon aria-hidden />
          </span>
          <h3>Find what's holding your website back</h3>
          <p>
            Scan up to 50 pages for broken links, missing titles and pages
            Google can't index.
          </p>
          {scan.isError ? (
            <p className="o-dash-error" role="alert">
              {getStandardErrorMessage(
                scan.error,
                "Could not start your scan.",
              )}
            </p>
          ) : null}
          <div className="o-actions">
            {domain ? (
              <button
                type="button"
                className="o-btn o-btn-secondary o-sm"
                disabled={scan.isPending}
                onClick={() => scan.mutate()}
              >
                {scan.isPending ? <Spinner size="xs" /> : null}
                {scan.isPending ? "Starting scan" : "Scan my website"}
              </button>
            ) : (
              <Link
                to="/p/$projectId/settings"
                params={{ projectId }}
                className="o-btn o-btn-secondary o-sm"
              >
                Add your website
              </Link>
            )}
          </div>
        </div>
      </DashPanel>
    );

  if (audit.status === AuditStatus.Running) {
    const isLighthouse = audit.currentPhase === "lighthouse";
    const isFinalizing = audit.currentPhase === "finalizing";
    const checked = isLighthouse
      ? audit.lighthouseCompleted + audit.lighthouseFailed
      : audit.pagesCrawled;
    const total = isLighthouse ? audit.lighthouseTotal : audit.pagesTotal;
    // A running crawl has at most a partial issue list, and an empty one is
    // not the same as a healthy site, so show progress instead.
    return (
      <DashPanel
        id="health"
        title="Site health"
        icon={icon}
        meta={`Started ${formatDay(audit.startedAt)}`}
        action={
          <PanelLink
            to="/p/$projectId/audit"
            params={{ projectId }}
            search={{ auditId: audit.id }}
          >
            View progress
          </PanelLink>
        }
      >
        <div className="o-dash-body o-dash-progress" role="status">
          <div className="o-dash-progress-head">
            <Spinner />
            <b>
              {isLighthouse
                ? "Running Lighthouse checks"
                : isFinalizing
                  ? "Preparing your results"
                  : audit.currentPhase === "discovery"
                    ? "Finding pages to scan"
                    : "Scanning your website"}
            </b>
          </div>
          {!isFinalizing ? (
            <div
              className="o-dash-bar"
              role="progressbar"
              aria-label={isLighthouse ? "Lighthouse checks" : "Pages crawled"}
              aria-valuemin={0}
              aria-valuemax={total || 1}
              aria-valuenow={checked}
            >
              <i
                style={{
                  width: `${Math.min(100, (checked / (total || 1)) * 100)}%`,
                }}
              />
            </div>
          ) : null}
          <p className="o-dash-quiet o-tnum">
            {isLighthouse
              ? `${fmtInt(checked)} of ${fmtInt(total)} checks${audit.lighthouseFailed > 0 ? ` (${fmtInt(audit.lighthouseFailed)} failed)` : ""}`
              : isFinalizing
                ? `${fmtInt(audit.pagesCrawled)} pages crawled. Finishing your report.`
                : `${fmtInt(checked)} of up to ${fmtInt(total)} pages crawled`}
          </p>
        </div>
      </DashPanel>
    );
  }

  const failed = audit.status === AuditStatus.Failed;
  const refused = audit.status === AuditStatus.Refused;
  const completed = audit.status === AuditStatus.Completed;
  return (
    <DashPanel
      id="health"
      title="Site health"
      icon={icon}
      meta={
        <MetaParts
          parts={[
            `${fmtInt(audit.pagesCrawled)} ${audit.pagesCrawled === 1 ? "page" : "pages"}`,
            `scanned ${formatDay(audit.startedAt)}`,
          ]}
        />
      }
      action={
        <PanelLink
          to="/p/$projectId/audit"
          params={{ projectId }}
          search={{ auditId: audit.id, tab: "issues" }}
        >
          Review issues
        </PanelLink>
      }
    >
      <div className="o-dash-body">
        {failed || refused ? (
          <p className="o-error-strip o-dash-inline-strip" role="status">
            <WarningIcon aria-hidden />
            <span>
              {refused
                ? "Your site refused our crawler, so the latest scan couldn't reach any pages."
                : "The latest scan didn't finish. Review the results or try again."}
            </span>
          </p>
        ) : null}
        {audit.topIssues.length === 0 ? (
          completed ? (
            <p className="o-dash-healthy">
              <CheckCircleIcon aria-hidden />
              No issues found. Your site looks healthy.
            </p>
          ) : (
            <p className="o-dash-quiet">Run the audit again to see issues.</p>
          )
        ) : (
          <>
            <div className="o-dash-chart-head">
              <h3 className="o-sub-title">Top issues</h3>
              <span className="o-hint">Pages affected</span>
            </div>
            <ul className="o-dash-list o-dash-issues">
              {audit.topIssues.map((issue) => (
                <li key={issue.issueType}>
                  <span
                    className="o-dash-sev"
                    title={SEVERITY[issue.severity].label}
                  >
                    <i
                      className="o-dot"
                      style={cssVars({ "--c": SEVERITY[issue.severity].color })}
                    />
                    <span className="o-sr">
                      {SEVERITY[issue.severity].label}:{" "}
                    </span>
                  </span>
                  <span className="o-dash-kw">
                    {issueTitles[issue.issueType] ?? issue.issueType}
                  </span>
                  <span className="o-tnum o-dash-n">{fmtInt(issue.count)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </DashPanel>
  );
}
