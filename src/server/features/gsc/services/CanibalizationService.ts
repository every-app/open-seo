import { GscConnectionRepository } from "@/server/features/gsc/repositories/GscConnectionRepository";
import { GscService } from "@/server/features/gsc/services/GscService";
import { resolveDateRange } from "@/server/features/gsc/searchAnalytics";
import { buildCannibalizationCandidates } from "@/server/features/gsc/cannibalizationCandidates";
import { CannibalizationCaseRepository } from "@/server/features/gsc/repositories/CannibalizationCaseRepository";
import type { CannibalizationClassification } from "@/server/features/gsc/repositories/CannibalizationCaseRepository";
import { safeHostname } from "@/shared/safe-url";
import { AppError } from "@/server/lib/errors";
import { normalizeCannibalizationQuery } from "@/shared/cannibalization";

async function getCandidates(projectId: string) {
  const decisions = await CannibalizationCaseRepository.list(projectId);
  const connection = await GscConnectionRepository.getByProjectId(projectId);
  if (!connection)
    return {
      connected: false as const,
      candidates: [],
      decisions,
      limited: false,
    };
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
    decisions,
    limited: result.rows.length === 1000,
    range,
  };
}

async function saveDecision(input: {
  projectId: string;
  domain: string | null;
  query: string;
  classification: CannibalizationClassification;
  primaryUrl: string | null;
  notes: string;
  userId: string;
}) {
  const query = normalizeCannibalizationQuery(input.query);
  if (!query) throw new AppError("VALIDATION_ERROR", "Informe a consulta.");
  const domain = input.domain ? safeHostname(`https://${input.domain}`) : null;
  if (
    input.primaryUrl &&
    (!domain || safeHostname(input.primaryUrl) !== domain)
  )
    throw new AppError(
      "VALIDATION_ERROR",
      "A URL principal deve pertencer ao projeto.",
    );
  if (
    (input.classification === "probable_conflict" ||
      input.classification === "technical_duplicate") &&
    !input.primaryUrl
  )
    throw new AppError("VALIDATION_ERROR", "Selecione a URL principal.");
  return CannibalizationCaseRepository.upsert({
    projectId: input.projectId,
    query,
    classification: input.classification,
    primaryUrl: input.primaryUrl,
    notes: input.notes.trim(),
    reviewedByUserId: input.userId,
  });
}

export const CanibalizationService = { getCandidates, saveDecision };
