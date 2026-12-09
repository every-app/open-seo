import type { BillingCustomerContext } from "@/server/billing/subscription";
import { CompetitiveRepository } from "../repositories/CompetitiveRepository";
import { DomainService } from "@/server/features/domain/services/DomainService";
import { dataforseoPricing } from "@/server/lib/dataforseo/pricing";
import { AppError } from "@/server/lib/errors";
import { creditsForProviderUsd } from "@/shared/billing";
import {
  buildGapMatrix,
  type RankingObservation,
} from "@/shared/competitive-gap";
import { safeHostname } from "@/shared/safe-url";
import { ProjectContextRepository } from "@/server/features/project-context/repositories/ProjectContextRepository";

const ROW_DEPTH = 100;

function estimateCredits(
  domainCount: number,
  market: { locationCode: number; languageCode: string },
) {
  const one = dataforseoPricing.domain.rankedKeywords({
    target: "example.com",
    ...market,
    limit: ROW_DEPTH,
  });
  return domainCount * creditsForProviderUsd(one);
}

async function getOverview(
  projectId: string,
  ownDomain: string,
  market: { locationCode: number; languageCode: string },
) {
  const [setup, run, latestAttempt, contextCompetitors] = await Promise.all([
    CompetitiveRepository.setup(projectId),
    CompetitiveRepository.latestRun(projectId),
    CompetitiveRepository.latestAttempt(projectId),
    ProjectContextRepository.listCompetitors(projectId),
  ]);
  const suggestions = contextCompetitors.filter(
    (row) =>
      row.domain !== ownDomain &&
      !setup.rivals.some((rival) => rival.domain === row.domain),
  );
  const preview = {
    domains: 1 + setup.rivals.length,
    rowDepth: ROW_DEPTH,
    estimatedCredits: estimateCredits(1 + setup.rivals.length, market),
    market,
    device: "not_supported" as const,
  };
  if (!run)
    return {
      setup,
      suggestions,
      preview,
      run: null,
      latestAttempt,
      matrix: [],
    };
  const [scope, observations] = await Promise.all([
    CompetitiveRepository.runScope(projectId, run.id),
    CompetitiveRepository.listObservations(projectId, run.id),
  ]);
  const recordedOwn =
    scope.domains.find((row) => row.isOwn === 1)?.domain ?? ownDomain;
  return {
    setup,
    suggestions,
    preview,
    run,
    latestAttempt,
    matrix: buildGapMatrix({
      ownDomain: recordedOwn,
      rivalDomains: scope.domains
        .filter((row) => row.isOwn === 0)
        .map((row) => row.domain),
      keywords: scope.keywords,
      observations,
    }),
  };
}

async function addRival(
  projectId: string,
  ownDomain: string,
  domain: string,
  kind: "direct" | "retailer" | "publisher" | "other",
) {
  if (domain === ownDomain)
    throw new AppError(
      "VALIDATION_ERROR",
      "O domínio do projeto não pode ser rival.",
    );
  const setup = await CompetitiveRepository.setup(projectId);
  if (setup.rivals.some((rival) => rival.domain === domain))
    throw new AppError("VALIDATION_ERROR", "Este rival já foi confirmado.");
  if (setup.rivals.length >= 4)
    throw new AppError(
      "VALIDATION_ERROR",
      "Compare até quatro rivais por projeto.",
    );
  return CompetitiveRepository.addRival({ projectId, domain, kind });
}

async function addCluster(
  projectId: string,
  ownDomain: string,
  input: { name: string; targetUrl: string | null; keywords: string[] },
) {
  if (input.targetUrl && safeHostname(input.targetUrl) !== ownDomain)
    throw new AppError(
      "VALIDATION_ERROR",
      "A URL-alvo deve pertencer ao domínio do projeto.",
    );
  const setup = await CompetitiveRepository.setup(projectId);
  if (setup.clusters.length >= 10)
    throw new AppError("VALIDATION_ERROR", "O projeto já possui dez clusters.");
  const keywords = [
    ...new Set(
      input.keywords.map((keyword) =>
        keyword.trim().toLocaleLowerCase("pt-BR"),
      ),
    ),
  ];
  return CompetitiveRepository.addCluster({
    projectId,
    name: input.name,
    targetUrl: input.targetUrl,
    keywords,
  });
}

async function collect(input: {
  projectId: string;
  ownDomain: string;
  market: { locationCode: number; languageCode: string };
  maxCredits: number;
  billingCustomer: BillingCustomerContext;
}) {
  const setup = await CompetitiveRepository.setup(input.projectId);
  if (!setup.rivals.length || !setup.clusters.length)
    throw new AppError(
      "VALIDATION_ERROR",
      "Confirme um rival e crie um cluster antes de pesquisar.",
    );
  const keywords = setup.clusters.flatMap((cluster) =>
    cluster.keywords.map((keyword) => ({
      clusterId: cluster.id,
      clusterName: cluster.name,
      targetUrl: cluster.targetUrl,
      keyword,
    })),
  );
  if (!keywords.length)
    throw new AppError(
      "VALIDATION_ERROR",
      "Adicione palavras aos clusters antes de pesquisar.",
    );
  const previousRun = await CompetitiveRepository.latestRun(input.projectId);
  if (
    previousRun?.locationCode === input.market.locationCode &&
    previousRun.languageCode === input.market.languageCode &&
    Date.now() - Date.parse(previousRun.startedAt) < 12 * 60 * 60 * 1000
  )
    throw new AppError(
      "VALIDATION_ERROR",
      "Já existe um retrato recente deste mercado. Reabra a matriz salva antes de iniciar outra coleta.",
    );
  const domains = [
    { domain: input.ownDomain, isOwn: true, kind: null },
    ...setup.rivals.map((rival) => ({
      domain: rival.domain,
      isOwn: false,
      kind: rival.kind,
    })),
  ];
  const estimatedCredits = estimateCredits(domains.length, input.market);
  if (estimatedCredits > input.maxCredits)
    throw new AppError(
      "VALIDATION_ERROR",
      `A coleta pode usar até ${estimatedCredits} créditos; o teto informado é ${input.maxCredits}.`,
    );

  const runId = crypto.randomUUID();
  await CompetitiveRepository.createRun({
    id: runId,
    projectId: input.projectId,
    ...input.market,
    rowDepth: ROW_DEPTH,
    estimatedCredits,
  });
  try {
    await CompetitiveRepository.snapshotScope({
      projectId: input.projectId,
      runId,
      domains,
      keywords,
    });
    for (const { domain } of domains) {
      const page = await DomainService.getKeywordsPage(
        {
          projectId: input.projectId,
          domain,
          ...input.market,
          page: 1,
          pageSize: ROW_DEPTH,
          sortMode: "traffic",
          sortOrder: "desc",
          filters: {},
        },
        input.billingCustomer,
      );
      const unique = new Map<string, RankingObservation>();
      for (const row of page.keywords) {
        const key = row.keyword.trim().toLocaleLowerCase("pt-BR");
        const candidate: RankingObservation = {
          domain,
          keyword: key,
          position: row.position,
          url: row.url,
          searchVolume: row.searchVolume,
          difficulty: row.keywordDifficulty,
          traffic: row.traffic,
          observedAt: page.fetchedAt,
        };
        const current = unique.get(key);
        if (
          !current ||
          (candidate.position !== null &&
            (current.position === null ||
              candidate.position < current.position))
        )
          unique.set(key, candidate);
      }
      await CompetitiveRepository.appendObservations(input.projectId, runId, [
        ...unique.values(),
      ]);
    }
    await CompetitiveRepository.finishRun(input.projectId, runId, "complete");
    return { runId, estimatedCredits };
  } catch (error) {
    await CompetitiveRepository.finishRun(input.projectId, runId, "error");
    throw error;
  }
}

export const CompetitiveService = {
  getOverview,
  addRival,
  addCluster,
  collect,
  removeRival: CompetitiveRepository.removeRival,
  removeCluster: CompetitiveRepository.removeCluster,
};
