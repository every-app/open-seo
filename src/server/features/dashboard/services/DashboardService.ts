import type { AuditStatus } from "@/shared/audit-status";
import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { sort } from "remeda";
import { safeHostname } from "@/shared/safe-url";
import { ActivationRepository } from "@/server/features/activation/repositories/ActivationRepository";
import { AuditRepository } from "@/server/features/audit/repositories/AuditRepository";
import { getIssueTypePageCountsForAudit } from "@/server/features/audit/repositories/auditSummaryQueries";
import { AnalyticsConnectionService } from "@/server/features/analytics/services/AnalyticsConnectionService";
import { AnalyticsProvider } from "@/shared/analytics";
import { GscConnectionRepository } from "@/server/features/gsc/repositories/GscConnectionRepository";
import { ReportRepository } from "@/server/features/reports/repositories/ReportRepository";

export type DashboardActivation = {
  domain: string | null;
  /** Older open tabs still read this shape when they refetch on focus. */
  ga4: {
    connected: boolean;
    propertyDisplayName: string | null;
    cardDismissedAt: string | null;
  };
  analytics: {
    provider: AnalyticsProvider | null;
    cardDismissedAt: string | null;
  };
  gsc: { connected: boolean; siteUrl: string | null };
  mcp: {
    authorizedAt: string | null;
    firstToolCallAt: string | null;
    // The agent cards above the checklist, separate from the agent step.
    cardDismissed: boolean;
  };
  // Workspace-wide: research, audits, and skill reports on any project count.
  competitorResearchedAt: string | null;
  keywordsResearchedAt: string | null;
  hasAudit: boolean;
  hasSkillReport: boolean;
  hasMultipleProjects: boolean;
  hasTeammate: boolean;
  dismissedSteps: string[];
};

export type DashboardAuditSummary = {
  id: string;
  status: AuditStatus;
  pagesCrawled: number;
  // The crawl's page limit; small sites finish below it.
  pagesTotal: number;
  currentPhase: string | null;
  lighthouseCompleted: number;
  lighthouseFailed: number;
  lighthouseTotal: number;
  startedAt: string;
  // Top issue types by severity then affected-page count, for the card's list.
  topIssues: {
    issueType: string;
    severity: "critical" | "warning" | "info";
    count: number;
  }[];
};

type DashboardOverview = { audit: DashboardAuditSummary | null };

async function getActivation(input: {
  userId: string;
  projectId: string;
  organizationId: string;
  domain: string | null;
}): Promise<DashboardActivation> {
  const [
    analytics,
    gsc,
    orgActivation,
    projectActivation,
    projectCount,
    hasTeammate,
    dismissals,
    research,
    hasAudit,
    hasSkillReport,
  ] = await Promise.all([
    AnalyticsConnectionService.listProjectAnalytics(input.projectId),
    GscConnectionRepository.getByProjectId(input.projectId),
    ActivationRepository.getOrganizationActivation(input.organizationId),
    ActivationRepository.getProjectActivation(input.projectId),
    ProjectRepository.countProjects(input.organizationId),
    ActivationRepository.hasTeammate(input.organizationId),
    ActivationRepository.getDismissals(input),
    ActivationRepository.getWorkspaceResearch(input.organizationId),
    AuditRepository.hasAuditInOrganization(input.organizationId),
    ReportRepository.hasSkillReportInOrganization(input.organizationId),
  ]);

  const ga4 = analytics.connected.find(
    (connection) => connection.provider === AnalyticsProvider.GoogleAnalytics,
  );
  return {
    domain: input.domain,
    hasMultipleProjects: projectCount > 1,
    hasTeammate,
    dismissedSteps: dismissals.skippedSteps,
    ga4: {
      connected: !!ga4,
      propertyDisplayName: ga4?.siteName ?? null,
      cardDismissedAt: projectActivation?.analyticsCardDismissedAt ?? null,
    },
    analytics: {
      provider: analytics.active?.provider ?? null,
      cardDismissedAt: projectActivation?.analyticsCardDismissedAt ?? null,
    },
    gsc: { connected: gsc !== null, siteUrl: gsc?.siteUrl ?? null },
    mcp: {
      authorizedAt: orgActivation?.firstMcpAuthorizedAt ?? null,
      firstToolCallAt: orgActivation?.firstMcpToolCallAt ?? null,
      cardDismissed: dismissals.agentCardDismissed,
    },
    competitorResearchedAt: research.competitorResearchedAt,
    keywordsResearchedAt: research.keywordResearchedAt,
    hasAudit,
    hasSkillReport,
  };
}

async function getOverview(input: {
  projectId: string;
  domain: string | null;
}): Promise<DashboardOverview> {
  return { audit: await getAuditSummary(input.projectId, input.domain) };
}

async function getAuditSummary(
  projectId: string,
  domain: string | null,
): Promise<DashboardAuditSummary | null> {
  const hostname = domain ? safeHostname(`https://${domain}`) : null;
  if (!hostname) return null;

  const audits = await AuditRepository.getAuditsByProject(projectId);
  const audit = audits.find(
    (candidate) => safeHostname(candidate.startUrl) === hostname,
  );
  if (!audit) return null;

  const typeRows = await getIssueTypePageCountsForAudit(audit.id);

  const severityRank = { critical: 0, warning: 1, info: 2 };
  const sorted = sort(
    typeRows.map((row) => ({
      issueType: row.issueType,
      severity: row.severity,
      count: row.pages,
    })),
    (a, b) =>
      severityRank[a.severity] - severityRank[b.severity] || b.count - a.count,
  );

  return {
    id: audit.id,
    status: audit.status,
    pagesCrawled: audit.pagesCrawled,
    pagesTotal: audit.pagesTotal,
    currentPhase: audit.currentPhase,
    lighthouseCompleted: audit.lighthouseCompleted,
    lighthouseFailed: audit.lighthouseFailed,
    lighthouseTotal: audit.lighthouseTotal,
    startedAt: audit.startedAt,
    topIssues: sorted.slice(0, 3),
  };
}

export const DashboardService = {
  setStepDismissed: ActivationRepository.setStepDismissed,
  getActivation,
  getOverview,
};
