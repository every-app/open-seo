import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRightIcon,
  BinocularsIcon,
  CopyIcon,
  ListChecksIcon,
  MagnifyingGlassIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import {
  Btn,
  Panel,
  PanelHead,
  SectionMessage,
} from "@/client/components/optic";
import { useAgentAccess } from "@/client/features/agent/useAgentAccess";
import { useReportRuns } from "./useReportRuns";
import { reportPrompt, type ReportSkill } from "@/types/schemas/reportRuns";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { copyText } from "@/client/lib/clipboard";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { autumnSeoDataCreditsToUsd } from "@/shared/billing";
import {
  LOOKUP_CREDITS,
  StarterSkill,
  TurnStatus,
} from "@/types/schemas/agent";
import { RetryButton } from "./parts";

const reports = [
  {
    skill: StarterSkill.SeoAudit,
    title: "SEO audit",
    icon: ListChecksIcon,
    description:
      "Prioritize fixes from your last crawl or a spot check of key pages.",
  },
  {
    skill: StarterSkill.KeywordResearch,
    title: "Keyword research",
    icon: MagnifyingGlassIcon,
    description:
      "Find keywords to target and decide which pages to write or update.",
  },
  {
    skill: StarterSkill.CompetitiveLandscape,
    title: "Competitor gaps",
    icon: BinocularsIcon,
    description:
      "See who outranks you and find topics they cover that you’ve missed.",
  },
] as const;

async function copyPrompt(text: string) {
  try {
    await copyText(text);
    toast.success("Prompt copied. Paste it into your connected agent.");
  } catch {
    toast.error("Couldn't copy to the clipboard");
  }
}

type ReportProps = { projectId: string; showExample: boolean };
type Run = ReturnType<typeof useReportRuns>;

export type ActiveReport = {
  id: string;
  title: string;
  updatedAt: string;
  status: string;
  stop: () => void;
  stopping: boolean;
};
type History = (active?: ActiveReport[]) => ReactNode;

function ReportStatus({ run }: { run: Run }) {
  if (run.query.isError)
    return (
      <>
        Couldn't check for reports in progress.
        <RetryButton
          pending={run.query.isFetching}
          onClick={() => void run.query.refetch()}
        />
      </>
    );
  if (run.blocked)
    return (
      <>
        You need available credits to generate reports.{" "}
        <Link to="/billing">Check billing</Link>
      </>
    );
  if (run.limitMessage) return run.limitMessage;
  if (isHostedClientAuthMode())
    return (
      <>
        Each run has a ${autumnSeoDataCreditsToUsd(LOOKUP_CREDITS)} budget for
        lookups. AI usage costs extra.
      </>
    );
  return null;
}

function ReportFailure({ item }: { item: Run["runs"][number] }) {
  // Slots can hold a failure until another run reuses them, even days later.
  const expiresAt = Date.parse(item.updatedAt) + 5 * 60_000;
  const [hidden, setHidden] = useState(() => expiresAt <= Date.now());
  useEffect(() => {
    if (hidden) return;
    const timer = setTimeout(() => setHidden(true), expiresAt - Date.now());
    return () => clearTimeout(timer);
  }, [expiresAt, hidden]);
  if (hidden) return null;

  let message = "Check your website and data sources, then try again.";
  if (item.status === TurnStatus.Interrupted)
    message = "Generation was interrupted. Try again.";
  else if (item.error === "AUTH_CONFIG_MISSING")
    message =
      "Ask your workspace owner to connect OpenRouter to generate reports.";
  else if (item.error) message = getStandardErrorMessage(new Error(item.error));

  return (
    <div className="o-error-strip" role="status">
      <WarningIcon aria-hidden />
      <span>
        <strong>{reportTitle(item.skill)} failed.</strong> {message}
      </span>
      <Btn size="sm" variant="quiet" onClick={() => setHidden(true)}>
        Dismiss
      </Btn>
    </div>
  );
}

function ReportOptions({
  domain,
  showExample,
  run,
}: {
  domain: string;
  showExample: boolean;
  run?: Run;
}) {
  // A new request clears previous errors. Concurrent runs can still fail
  // after that request starts, regardless of which one started first.
  const failures = run?.runs.filter(
    (item) =>
      (item.status === TurnStatus.Failed ||
        item.status === TurnStatus.Interrupted) &&
      item.updatedAt >= run.runs[0].startedAt,
  );
  return (
    <Panel labelledBy="create-report" className="o-rp-create">
      <PanelHead id="create-report" title={`Create a report for ${domain}`} />
      <div className="o-rp-options">
        {reports.map((report) => (
          <article key={report.skill}>
            <h3>
              <report.icon weight="duotone" aria-hidden />
              {report.title}
            </h3>
            <p>{report.description}</p>
            <div className="o-rp-actions">
              {run ? (
                <Btn
                  size="sm"
                  className="o-rp-generate"
                  disabled={run.disabled}
                  aria-label={`Generate ${report.title}`}
                  onClick={() => run.start.mutate(report.skill)}
                >
                  Generate
                </Btn>
              ) : (
                <Btn
                  size="sm"
                  icon={<CopyIcon />}
                  onClick={() =>
                    void copyPrompt(reportPrompt(report.skill, domain))
                  }
                >
                  Copy prompt
                </Btn>
              )}
              {showExample &&
                report.skill === StarterSkill.SeoAudit &&
                isHostedClientAuthMode() && (
                  <a
                    className="o-btn o-btn-quiet o-sm"
                    href="https://app.openseo.so/s/QEZZWxoLl4TpzhKxeiNRGuM_Hj15eUzY"
                    target="_blank"
                    rel="noreferrer"
                  >
                    View example <ArrowUpRightIcon aria-hidden />
                  </a>
                )}
            </div>
          </article>
        ))}
      </div>
      <div className="o-rp-status" role="status">
        {run ? (
          <ReportStatus run={run} />
        ) : (
          <>
            Paste a prompt into your connected agent to save a report here.{" "}
            <Link to="/ai">Set up your agent</Link>
          </>
        )}
      </div>
      {failures?.map((item) => (
        <ReportFailure key={item.id} item={item} />
      ))}
    </Panel>
  );
}

function reportTitle(skill: ReportSkill) {
  return reports.find((report) => report.skill === skill)?.title;
}

function GenerateReports({
  children,
  ...props
}: ReportProps & { domain: string; children: History }) {
  const run = useReportRuns(props.projectId);
  const active = run.runs.flatMap((item) =>
    item.status === TurnStatus.Running
      ? [
          {
            id: item.id,
            title: reportTitle(item.skill) ?? item.skill,
            updatedAt: item.startedAt,
            status: run.query.isError
              ? "Reconnecting…"
              : isHostedClientAuthMode()
                ? "Generating… You can leave this page."
                : "Generating…",
            stop: () => run.stop.mutate(item.id),
            stopping: run.stop.isPending && run.stop.variables === item.id,
          },
        ]
      : [],
  );
  return (
    <>
      <ReportOptions {...props} run={run} />
      {!run.query.isPending && children(active)}
    </>
  );
}

export function ReportGenerator({
  projectId,
  showExample,
  children,
}: ReportProps & { children: History }) {
  const access = useAgentAccess(projectId);
  const projects = useQuery(projectsQueryOptions());
  const project = projects.data?.find((row) => row.id === projectId);
  if (projects.isPending || access.isPending)
    return (
      <p className="o-sr" role="status">
        Loading report options
      </p>
    );
  if (project?.domain && access.data)
    return (
      <GenerateReports
        projectId={projectId}
        domain={project.domain}
        showExample={showExample}
      >
        {children}
      </GenerateReports>
    );
  const failed = access.isError ? access : projects;
  return (
    <>
      {!project || access.isError ? (
        <Panel>
          <SectionMessage
            compact
            title="Couldn't load report options"
            actions={
              <RetryButton
                pending={failed.isFetching}
                onClick={() => void failed.refetch()}
              />
            }
          />
        </Panel>
      ) : !project.domain ? (
        <Panel>
          <SectionMessage
            compact
            title="Add your website to generate reports"
            actions={
              <Link
                className="o-btn o-btn-secondary"
                to="/p/$projectId/settings"
                params={{ projectId }}
              >
                Project settings
              </Link>
            }
          />
        </Panel>
      ) : (
        <ReportOptions domain={project.domain} showExample={showExample} />
      )}
      {children()}
    </>
  );
}
