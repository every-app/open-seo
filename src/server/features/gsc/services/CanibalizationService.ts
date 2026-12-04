import { GscConnectionRepository } from "@/server/features/gsc/repositories/GscConnectionRepository";
import { GscService } from "@/server/features/gsc/services/GscService";
import { resolveDateRange } from "@/server/features/gsc/searchAnalytics";
import { buildCannibalizationCandidates } from "@/server/features/gsc/cannibalizationCandidates";

async function getCandidates(projectId: string) {
  const connection = await GscConnectionRepository.getByProjectId(projectId);
  if (!connection)
    return { connected: false as const, candidates: [], limited: false };
  const range = resolveDateRange({ dateRange: "last_3_months" });
  const result = await GscService.getPerformance({
    projectId,
    ...range,
    type: "web",
    dimensions: ["query", "page"],
    rowLimit: 1000,
    dataState: "final",
  });
  return {
    connected: true as const,
    candidates: buildCannibalizationCandidates(result.rows),
    limited: result.rows.length === 1000,
    range,
  };
}

export const CanibalizationService = { getCandidates };
