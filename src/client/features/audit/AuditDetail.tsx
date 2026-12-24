import { useReadOnly } from "@/client/features/team/readOnly";
import { ConfigureAuditSchedule } from "./AuditScheduleDialog";
import { AuditTrigger } from "@/shared/audit-schedule";
import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { WarningIcon, ArrowClockwiseIcon } from "@phosphor-icons/react";
import {
  PageFrame,
  PageHead,
  SectionMessage,
  Spinner,
  SkeletonRows,
} from "@/client/components/optic";
import {
  getAuditSummary,
  getAuditStatus,
  type getAuditHistory,
} from "@/serverFunctions/audit";
import { RunningView } from "@/client/features/audit/RunningView";
import { ResultsView } from "@/client/features/audit/results/ResultsView";
import { useRerunAudit } from "@/client/features/audit/results/useRerunAudit";
import type { AuditResultsData } from "@/client/features/audit/results/types";
import {
  fetchIssueRows,
  toIssueGroups,
} from "@/client/features/audit/results/issueData";
import {
  AUDIT_PROMPT_PAGES,
  auditPrompt,
  isCrawlStop,
} from "@/client/features/audit/results/fixPrompt";
import { CopyPromptButton } from "@/client/features/audit/results/CopyPromptButton";
import {
  extractHostname,
  extractPathname,
  formatStartedAt,
} from "@/client/features/audit/shared";
import { AuditStatusLabel, errorText } from "@/client/features/audit/display";
import { SUPPORT_EMAIL } from "@/client/lib/support";
import { AuditStatus } from "@/shared/audit-status";

type AuditTab = "issues" | "pages" | "performance";
type StatusData = Awaited<ReturnType<typeof getAuditStatus>>;

export function AuditDetail({
  projectId,
  auditId,
  tab,
  issue,
  onTabChange,
  onIssueChange,
}: {
  projectId: string;
  auditId: string;
  tab: string;
  /** The open issue type, or `page:<url>` for a page. */
  issue: string | undefined;
  onTabChange: (tab: AuditTab) => void;
  onIssueChange: (issue: string | undefined) => void;
}) {
  const readOnly = useReadOnly();
  const queryClient = useQueryClient();
  const statusQuery = useQuery({
    queryKey: ["audit-status", projectId, auditId],
    queryFn: () => getAuditStatus({ data: { projectId, auditId } }),
    refetchInterval: (query) => {
      const data = query.state.data;
      return data?.status === AuditStatus.Running ? 3000 : false;
    },
  });

  const isFailed = statusQuery.data?.status === AuditStatus.Failed;
  const isRunning = statusQuery.data?.status === AuditStatus.Running;
  const isFinished = statusQuery.data !== undefined && !isRunning;
  // Terminal runs never restart. Opening one from history can load the
  // report in parallel with its current status. A new or running crawl must
  // still finish before we cache its summary. Both reads check the project.
  const finishedInHistory =
    statusQuery.isPending &&
    queryClient
      .getQueryData<Awaited<ReturnType<typeof getAuditHistory>>>([
        "audit-history",
        projectId,
      ])
      ?.some(
        (audit) => audit.id === auditId && audit.status !== AuditStatus.Running,
      );

  // Failed audits keep whatever pages were crawled before the failure
  // (persistence is per-batch), so fetch results for them too and show the
  // partial crawl instead of a dead end.
  const resultsQuery = useQuery({
    queryKey: ["audit-results", projectId, auditId],
    queryFn: () => getAuditSummary({ data: { projectId, auditId } }),
    enabled: isFinished || !!finishedInHistory,
  });

  const status = statusQuery.data;
  const results = isFinished ? resultsQuery.data : undefined;
  const head = (
    <PageHead
      parent={
        <Link
          className="o-crumb-link"
          to="/p/$projectId/audit"
          params={{ projectId }}
        >
          Site Audit
        </Link>
      }
      title={
        status ? (
          siteName(status.startUrl)
        ) : (
          <span className="o-ghost" style={{ width: 160, height: 10 }} />
        )
      }
      meta={
        status ? (
          <>
            {status.trigger === AuditTrigger.Scheduled ? (
              <span className="o-badge">Scheduled</span>
            ) : null}
            <AuditStatusLabel status={status.status} />
            <span className="o-tnum">{formatStartedAt(status.startedAt)}</span>
          </>
        ) : null
      }
      actions={
        !readOnly && (
          <>
            <ConfigureAuditSchedule projectId={projectId} />
            {results ? (
              <>
                <AuditPromptButton
                  projectId={projectId}
                  data={results}
                  stoppedEarly={isFailed}
                />
                <RerunButton projectId={projectId} data={results} />
              </>
            ) : null}
          </>
        )
      }
    />
  );

  return (
    <div className="o-area-audit">
      <PageFrame head={head}>
        <Body
          projectId={projectId}
          status={status}
          statusQuery={statusQuery}
          resultsQuery={resultsQuery}
          tab={tab}
          issue={issue}
          onTabChange={onTabChange}
          onIssueChange={onIssueChange}
          isFailed={isFailed}
          isRunning={isRunning}
        />
      </PageFrame>
    </div>
  );
}

function Body({
  projectId,
  status,
  statusQuery,
  resultsQuery,
  tab,
  issue,
  onTabChange,
  onIssueChange,
  isFailed,
  isRunning,
}: {
  projectId: string;
  status: StatusData | undefined;
  statusQuery: {
    isError: boolean;
    error: unknown;
    isFetching: boolean;
    refetch: () => unknown;
  };
  resultsQuery: {
    data: AuditResultsData | undefined;
    isPending: boolean;
    isError: boolean;
    error: unknown;
    isFetching: boolean;
    refetch: () => unknown;
  };
  tab: string;
  issue: string | undefined;
  onTabChange: (tab: AuditTab) => void;
  onIssueChange: (issue: string | undefined) => void;
  isFailed: boolean;
  isRunning: boolean;
}) {
  if (statusQuery.isError) {
    return (
      <LoadError
        title="Couldn't open this audit"
        message={errorText(statusQuery.error, "It may have been deleted.")}
        retrying={statusQuery.isFetching}
        onRetry={() => void statusQuery.refetch()}
      />
    );
  }
  if (!status) return <OpeningPanel label="Opening the audit" />;
  if (isRunning) return <RunningView projectId={projectId} status={status} />;
  if (resultsQuery.isError) {
    return (
      <LoadError
        title="Couldn't load the results"
        message={errorText(
          resultsQuery.error,
          "Something went wrong. Try again in a moment.",
        )}
        retrying={resultsQuery.isFetching}
        onRetry={() => void resultsQuery.refetch()}
      />
    );
  }
  const data = resultsQuery.data;
  if (!data) return <OpeningPanel label="Loading the results" />;

  // A failed audit keeps the pages it crawled before it stopped.
  if (isFailed && data.pageCount === 0) {
    return <FailedEmpty projectId={projectId} data={data} status={status} />;
  }
  return (
    <ResultsView
      projectId={projectId}
      data={data}
      tab={tab}
      issue={issue}
      onTabChange={onTabChange}
      onIssueChange={onIssueChange}
      stoppedEarly={isFailed}
    />
  );
}

/** "openseo.so", or "example.com/blog" for an audit started below the root. */
function siteName(startUrl: string) {
  const path = extractPathname(startUrl);
  return extractHostname(startUrl) + (path && path !== "/" ? path : "");
}

/** Every issue type in the audit as one prompt for an AI coding agent. */
function AuditPromptButton({
  projectId,
  data,
  stoppedEarly,
}: {
  projectId: string;
  data: AuditResultsData;
  stoppedEarly: boolean;
}) {
  const groups = useMemo(
    () => toIssueGroups(data.issueGroups),
    [data.issueGroups],
  );
  const ref = { projectId, auditId: data.audit.id };
  // A clean audit, or one whose only issue is the crawl's own limit, has
  // nothing to hand over.
  if (groups.every((group) => isCrawlStop(group.issueType))) return null;
  const build = async () => {
    const issues = await Promise.all(
      groups.map(async (group) => ({
        group,
        rows: await fetchIssueRows(ref, group.issueType, AUDIT_PROMPT_PAGES),
      })),
    );
    return auditPrompt(
      { ...ref, canonicalHost: data.canonicalHost, pageCount: data.pageCount },
      issues,
      stoppedEarly,
    );
  };
  return (
    <CopyPromptButton
      build={build}
      title="Copy a prompt for your AI coding agent to fix this audit's issues"
    />
  );
}

function RerunButton({
  projectId,
  data,
}: {
  projectId: string;
  data: AuditResultsData;
}) {
  const rerun = useRerunAudit({
    projectId,
    audit: data.audit,
    renderJavaScript: data.audit.config.renderJavaScript === true,
  });
  return (
    <button
      type="button"
      className="o-btn o-btn-secondary o-sm"
      disabled={rerun.isPending}
      title="Start a new audit with the same settings"
      onClick={() => rerun.mutate()}
    >
      {rerun.isPending ? (
        <Spinner size="xs" />
      ) : (
        <ArrowClockwiseIcon aria-hidden />
      )}
      <span className="o-t">Run again</span>
    </button>
  );
}

function OpeningPanel({ label }: { label: string }) {
  return (
    <section className="o-panel o-thick o-cast" aria-busy>
      <header className="o-res-head" aria-hidden>
        <span className="o-ghost" style={{ width: 180, height: 14 }} />
      </header>
      <SkeletonRows label={label} />
    </section>
  );
}

function LoadError({
  title,
  message,
  retrying,
  onRetry,
}: {
  title: string;
  message: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <section className="o-panel o-thick o-cast">
      <SectionMessage
        icon={WarningIcon}
        tone="bad"
        title={title}
        actions={
          <button
            type="button"
            className="o-btn o-btn-secondary o-sm"
            disabled={retrying}
            onClick={onRetry}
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
        {message}
      </SectionMessage>
    </section>
  );
}

function FailedEmpty({
  projectId,
  data,
  status,
}: {
  projectId: string;
  data: AuditResultsData;
  status: StatusData;
}) {
  const readOnly = useReadOnly();
  return (
    <section className="o-panel o-thick o-cast">
      <SectionMessage
        icon={WarningIcon}
        tone="bad"
        title="This audit stopped before it crawled any pages"
        actions={!readOnly && <RerunButton projectId={projectId} data={data} />}
      >
        Run it again, or email{" "}
        <a className="o-link" href={`mailto:${SUPPORT_EMAIL}`}>
          {SUPPORT_EMAIL}
        </a>{" "}
        if this keeps happening.
        {status.errorCode ? (
          <span className="o-err-code">Code: {status.errorCode}</span>
        ) : null}
      </SectionMessage>
    </section>
  );
}
