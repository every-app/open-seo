import { AppError } from "@/server/lib/errors";
import { ExecutiveInsightsService } from "@/server/features/dashboard/services/ExecutiveInsightsService";
import { ReportService } from "@/server/features/reports/services/ReportService";
import type { InsightRange } from "@/shared/insight-metrics";
import { insightReportHtml } from "../insightReportHtml";
import { InsightDashboardRepository } from "../repositories/InsightDashboardRepository";

async function generate(input: {
  projectId: string;
  organizationId: string;
  userId: string;
  dashboardId: string;
  dateRange: InsightRange;
  canReadCommercial: boolean;
}) {
  const views = await InsightDashboardRepository.list(input.projectId);
  const view = views.find((item) => item.id === input.dashboardId);
  if (!view)
    throw new AppError("NOT_FOUND", "Painel não encontrado neste projeto.");
  if (
    view.metricIds.includes("ga4.purchaseRevenue") &&
    !input.canReadCommercial
  )
    throw new AppError(
      "FORBIDDEN",
      "Sua função não permite gerar relatório com receita.",
    );
  const result = await ExecutiveInsightsService.getExecutiveInsights(
    input.projectId,
    input.dateRange,
    input.canReadCommercial,
  );
  const metrics = view.metricIds.flatMap((id) =>
    result.metrics.filter((metric) => metric.id === id),
  );
  if (!metrics.length)
    throw new AppError(
      "VALIDATION_ERROR",
      "O painel não tem métricas disponíveis.",
    );
  const generatedAt = new Date().toISOString();
  const title = `${view.name.slice(0, 80)} — ${generatedAt.slice(0, 16)} — ${crypto.randomUUID().slice(0, 8)}`;
  return ReportService.saveReport({
    projectId: input.projectId,
    organizationId: input.organizationId,
    title,
    summary: `Edição do painel ${view.name}; ${metrics.length} métricas; gerada em ${generatedAt}.`,
    html: insightReportHtml({ title, generatedAt, metrics }),
    skill: "insight-dashboard",
    createdBy: "OpenSEO",
    createdByUserId: input.userId,
  });
}

export const InsightReportService = { generate };
