import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  getExecutiveInsights: vi.fn(),
  saveReport: vi.fn(),
}));

vi.mock("../repositories/InsightDashboardRepository", () => ({
  InsightDashboardRepository: { list: mocks.list },
}));
vi.mock(
  "@/server/features/dashboard/services/ExecutiveInsightsService",
  () => ({
    ExecutiveInsightsService: {
      getExecutiveInsights: mocks.getExecutiveInsights,
    },
  }),
);
vi.mock("@/server/features/reports/services/ReportService", () => ({
  ReportService: { saveReport: mocks.saveReport },
}));

import { InsightReportService } from "./InsightReportService";

const input = {
  projectId: "project-1",
  organizationId: "org-1",
  userId: "user-1",
  dashboardId: "view-1",
  dateRange: "last_28_days" as const,
};

describe("InsightReportService", () => {
  it("não grava receita em relatórios que podem ser compartilhados publicamente", async () => {
    mocks.list.mockResolvedValue([
      { id: "view-1", metricIds: ["ga4.purchaseRevenue"] },
    ]);
    await expect(InsightReportService.generate(input)).rejects.toThrow();
    expect(mocks.getExecutiveInsights).not.toHaveBeenCalled();
    expect(mocks.saveReport).not.toHaveBeenCalled();
  });
});
