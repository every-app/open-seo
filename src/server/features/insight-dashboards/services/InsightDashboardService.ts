import { AppError } from "@/server/lib/errors";
import type { InsightMetricId } from "@/shared/insight-metrics";
import { InsightDashboardRepository } from "../repositories/InsightDashboardRepository";

async function save(params: {
  id?: string;
  projectId: string;
  userId: string;
  name: string;
  metricIds: InsightMetricId[];
  canReadCommercial: boolean;
}) {
  if (
    params.metricIds.includes("ga4.purchaseRevenue") &&
    !params.canReadCommercial
  )
    throw new AppError(
      "FORBIDDEN",
      "Sua função não permite incluir receita neste painel.",
    );
  const existing = params.id
    ? await InsightDashboardRepository.get(params.projectId, params.id)
    : null;
  if (params.id && !existing)
    throw new AppError("NOT_FOUND", "Painel não encontrado neste projeto.");
  if (existing && existing.createdByUserId !== params.userId)
    throw new AppError(
      "FORBIDDEN",
      "Somente quem criou o painel pode alterá-lo.",
    );
  if (!existing) {
    const views = await InsightDashboardRepository.list(params.projectId);
    if (views.length >= 20)
      throw new AppError(
        "VALIDATION_ERROR",
        "O projeto já possui 20 painéis salvos.",
      );
  }
  return InsightDashboardRepository.save({
    id: existing?.id ?? crypto.randomUUID(),
    projectId: params.projectId,
    userId: params.userId,
    name: params.name,
    metricIds: params.metricIds,
    isUpdate: Boolean(existing),
  });
}

async function remove(projectId: string, id: string, userId: string) {
  const existing = await InsightDashboardRepository.get(projectId, id);
  if (!existing)
    throw new AppError("NOT_FOUND", "Painel não encontrado neste projeto.");
  if (existing.createdByUserId !== userId)
    throw new AppError(
      "FORBIDDEN",
      "Somente quem criou o painel pode excluí-lo.",
    );
  await InsightDashboardRepository.remove(projectId, id, userId);
}

export const InsightDashboardService = {
  list: InsightDashboardRepository.list,
  save,
  remove,
};
