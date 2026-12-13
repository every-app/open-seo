import { beforeEach, expect, it, vi } from "vitest";
import { AnalyticsProvider } from "@/shared/analytics";
import { DashboardService } from "./DashboardService";

const repository = vi.hoisted(() => ({
  analytics: vi.fn(),
  audits: vi.fn(),
  issues: vi.fn(),
}));
vi.mock("@/server/features/projects/repositories/ProjectRepository", () => ({
  ProjectRepository: { countProjects: () => 1 },
}));
vi.mock(
  "@/server/features/activation/repositories/ActivationRepository",
  () => ({
    ActivationRepository: {
      getOrganizationActivation: () => null,
      getProjectActivation: () => ({ analyticsCardDismissedAt: "2026-12-12" }),
      hasTeammate: () => false,
      getDismissals: () => ({ skippedSteps: [], agentCardDismissed: false }),
      getWorkspaceResearch: () => ({}),
    },
  }),
);
vi.mock(
  "@/server/features/analytics/services/AnalyticsConnectionService",
  () => ({
    AnalyticsConnectionService: { listProjectAnalytics: repository.analytics },
  }),
);
vi.mock("@/server/features/gsc/repositories/GscConnectionRepository", () => ({
  GscConnectionRepository: { getByProjectId: () => null },
}));
vi.mock("@/server/features/reports/repositories/ReportRepository", () => ({
  ReportRepository: { hasSkillReportInOrganization: () => false },
}));
vi.mock("@/server/features/audit/repositories/AuditRepository", () => ({
  AuditRepository: {
    hasAuditInOrganization: () => false,
    getAuditsByProject: repository.audits,
  },
}));
vi.mock("@/server/features/audit/repositories/auditSummaryQueries", () => ({
  getIssueTypePageCountsForAudit: repository.issues,
}));

const ownAudit = {
  id: "own-site",
  startUrl: "https://www.example.com/about",
  status: "completed",
  pagesCrawled: 50,
  startedAt: "2026-10-01T00:00:00Z",
};
const competitor = {
  ...ownAudit,
  id: "competitor",
  startUrl: "https://example.com.other.net/",
};

beforeEach(() => {
  repository.analytics.mockResolvedValue({ active: null, connected: [] });
  repository.audits.mockResolvedValue([competitor, ownAudit]);
  repository.issues.mockResolvedValue([]);
});

it("shows the newest audit matching the saved website instead of a newer competitor audit", async () => {
  const result = await DashboardService.getOverview({
    projectId: "project",
    domain: "example.com",
  });
  expect(result.audit?.id).toBe("own-site");
});

it("includes the active performance-check phase after the page crawl finishes", async () => {
  repository.audits.mockResolvedValue([
    {
      ...ownAudit,
      status: "running",
      pagesTotal: 50,
      currentPhase: "lighthouse",
      lighthouseCompleted: 9,
      lighthouseFailed: 1,
      lighthouseTotal: 20,
    },
  ]);
  const result = await DashboardService.getOverview({
    projectId: "project",
    domain: "example.com",
  });
  expect(result.audit).toMatchObject({
    currentPhase: "lighthouse",
    lighthouseCompleted: 9,
    lighthouseFailed: 1,
    lighthouseTotal: 20,
  });
});

it.each([null, "other.example.com", "example.net"])(
  "shows no audit when the saved website is %s",
  async (domain) => {
    expect(
      await DashboardService.getOverview({ projectId: "project", domain }),
    ).toEqual({ audit: null });
    expect(repository.issues).not.toHaveBeenCalled();
  },
);

// The pre-multi-provider DashboardPage reads ga4 before it can display any
// panel. Exercise those reads against the response delivered on window focus.
it.each([true, false])(
  "keeps older dashboard tabs working with GA4 connected = %s",
  async (connected) => {
    const active = { provider: AnalyticsProvider.PostHog, siteName: "Stats" };
    repository.analytics.mockResolvedValueOnce({
      active,
      connected: connected
        ? [
            active,
            { provider: AnalyticsProvider.GoogleAnalytics, siteName: "Site" },
          ]
        : [active],
    });
    const response = await DashboardService.getActivation({
      userId: "user",
      organizationId: "org",
      projectId: "project",
      domain: null,
    });
    expect(response.ga4.connected || !response.ga4.cardDismissedAt).toBe(
      connected,
    );
    expect(response.ga4.propertyDisplayName).toBe(connected ? "Site" : null);
    expect(response.analytics.provider).toBe(AnalyticsProvider.PostHog);
  },
);
