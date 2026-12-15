import { RankTrackingRepository } from "@/server/features/rank-tracking/repositories/RankTrackingRepository";
import type { rankTrackingKeywords } from "@/db/schema";
import {
  customerHasPaidPlan,
  getPaidPlanId,
  type BillingCustomerContext,
} from "@/server/billing/subscription";
import {
  createDataforseoClient,
  fetchKeywordMetricsForList,
} from "@/server/lib/dataforseo";
import { AppError } from "@/server/lib/errors";
import {
  getSerpPricing,
  quoteRankCheck,
  resolveRankCheckSerpPlan,
} from "@/server/lib/serp-provider";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import {
  getKeywordDataCountryCode,
  resolveKeywordDataLanguage,
} from "@/shared/keyword-locations";
import {
  BASE_KEYWORDS_PER_CONFIG,
  devicesCount,
  estimateScheduledRankCheckCredits,
  isScheduledRankTrackingInterval,
  keywordsPerConfigForPlan,
  MAX_KEYWORDS_PER_CONFIG,
} from "@/shared/rank-tracking";
import { cleanKeywordText } from "@/shared/keyword-text";

/**
 * How many keywords the organization's plan lets one tracker hold, for a
 * tracker that would hold `keywordCount`. Every plan allows the base limit,
 * so a tracker within it skips the plan lookup and gets the base limit back.
 * Deployments without billing have no plans and get the highest limit.
 */
async function keywordLimit(organizationId: string, keywordCount: number) {
  if (keywordCount <= BASE_KEYWORDS_PER_CONFIG) return BASE_KEYWORDS_PER_CONFIG;
  if (!(await isHostedServerAuthMode())) return MAX_KEYWORDS_PER_CONFIG;
  return keywordsPerConfigForPlan(await getPaidPlanId(organizationId));
}

async function addKeywords(
  tracker: { configId: string; projectId: string; organizationId: string },
  keywords: string[],
  approval:
    | { kind: "direct_user_action" }
    | {
        kind: "credit_ceiling";
        maxEstimatedScheduledCheckCredits?: number;
      },
  // Keep the keyword exactly as typed instead of lowercasing it. "Nodex" and
  // "nodex" are then two separately tracked (and separately billed) keywords.
  matchCase = false,
) {
  const { configId, projectId, organizationId } = tracker;
  const config = await getValidatedConfig(configId, projectId);
  const existing = await RankTrackingRepository.getKeywordsForConfig(configId);

  const existingKeywords = new Set(existing.map((kw) => kw.keyword));
  const seen = new Set<string>();
  const newRows: (typeof rankTrackingKeywords.$inferInsert)[] = [];

  for (const raw of keywords) {
    const cleaned = cleanKeywordText(raw);
    // Lowercase with the tracker's language: Turkish "İstanbul" and "KIRMIZI"
    // become "istanbul" and "kırmızı", not different words.
    const normalized = matchCase
      ? cleaned
      : cleaned.toLocaleLowerCase(config.languageCode);
    if (
      normalized &&
      !seen.has(normalized) &&
      !existingKeywords.has(normalized) &&
      // Rows added before language-aware lowercasing used toLowerCase(), so
      // a Turkish re-add must not create a twin of that older row.
      (matchCase || !existingKeywords.has(cleaned.toLowerCase()))
    ) {
      seen.add(normalized);
      newRows.push({
        id: crypto.randomUUID(),
        configId,
        keyword: normalized,
        matchCase,
      });
    }
  }

  // A tracker already over its limit (after a downgrade) keeps its keywords
  // and its checks; it only takes no new ones.
  const limit = await keywordLimit(
    organizationId,
    existing.length + newRows.length,
  );
  const rows = newRows.slice(0, Math.max(0, limit - existing.length));
  const overLimit =
    rows.length < newRows.length
      ? { limit, notAdded: newRows.length - rows.length }
      : undefined;

  const scheduleInterval = isScheduledRankTrackingInterval(
    config.scheduleInterval,
  )
    ? config.scheduleInterval
    : null;
  let scheduledEstimate:
    | ReturnType<typeof estimateScheduledRankCheckCredits>
    | undefined;
  const pricing =
    rows.length > 0 && scheduleInterval
      ? await getSerpPricing(config.locationCode)
      : null;
  if (pricing && scheduleInterval) {
    scheduledEstimate = estimateScheduledRankCheckCredits(
      quoteRankCheck(
        pricing,
        [...existing, ...rows].map((kw) => kw.keyword),
        config,
      ),
      scheduleInterval,
    );
    if (
      approval.kind === "credit_ceiling" &&
      (approval.maxEstimatedScheduledCheckCredits == null ||
        scheduledEstimate.costCredits >
          approval.maxEstimatedScheduledCheckCredits)
    ) {
      throw scheduledApprovalError(scheduleInterval, scheduledEstimate);
    }
  }

  const addedIds =
    rows.length > 0
      ? await RankTrackingRepository.addKeywordsToConfig(rows)
      : [];

  if (
    pricing &&
    scheduleInterval &&
    addedIds.length > 0 &&
    approval.kind === "credit_ceiling"
  ) {
    const persisted =
      await RankTrackingRepository.getKeywordsForConfig(configId);
    scheduledEstimate = estimateScheduledRankCheckCredits(
      quoteRankCheck(
        pricing,
        persisted.map((kw) => kw.keyword),
        config,
      ),
      scheduleInterval,
    );
    if (
      approval.maxEstimatedScheduledCheckCredits == null ||
      scheduledEstimate.costCredits > approval.maxEstimatedScheduledCheckCredits
    ) {
      await RankTrackingRepository.removeKeywordsFromConfig(addedIds, configId);
      throw scheduledApprovalError(scheduleInterval, scheduledEstimate);
    }
  }

  return { added: addedIds.length, addedIds, scheduledEstimate, overLimit };
}

async function removeKeywords(
  configId: string,
  projectId: string,
  keywordIds: string[],
) {
  await getValidatedConfig(configId, projectId);
  const uniqueIds = [...new Set(keywordIds)];
  const removedIds = await RankTrackingRepository.removeKeywordsFromConfig(
    uniqueIds,
    configId,
  );
  return { removed: removedIds.length, removedIds };
}

async function setKeywordsPinned(
  configId: string,
  projectId: string,
  keywordIds: string[],
  pinned: boolean,
) {
  await getValidatedConfig(configId, projectId);
  const updatedIds = await RankTrackingRepository.setKeywordsPinned(
    [...new Set(keywordIds)],
    configId,
    pinned,
  );
  return { updated: updatedIds.length, updatedIds };
}

async function estimateCost(
  configId: string,
  projectId: string,
  organizationId: string,
  additionalKeywords: readonly string[] = [],
  requestedSchedule?: "daily" | "weekly" | "monthly",
) {
  const config = await getValidatedConfig(configId, projectId);
  const existing = await RankTrackingRepository.getKeywordsForConfig(configId);
  const existingKeywordCount = existing.length;
  const limit = await keywordLimit(
    organizationId,
    existingKeywordCount + additionalKeywords.length,
  );
  const keywords = [
    ...existing.map((kw) => kw.keyword),
    ...additionalKeywords,
  ].slice(0, Math.max(existingKeywordCount, limit));
  const keywordCount = keywords.length;
  const { costUsd, costCredits, pricing } = await resolveRankCheckSerpPlan(
    config,
    keywords,
  );
  const scheduleInterval = requestedSchedule ?? config.scheduleInterval;
  return {
    costUsd,
    costCredits,
    keywordCount,
    devicesCount: devicesCount(config.devices),
    totalChecks: keywordCount * devicesCount(config.devices),
    existingKeywordCount,
    additionalKeywordCount: keywordCount - existingKeywordCount,
    scheduledEstimate: isScheduledRankTrackingInterval(scheduleInterval)
      ? estimateScheduledRankCheckCredits(
          quoteRankCheck(pricing, keywords, config),
          scheduleInterval,
        )
      : undefined,
  };
}

async function previewCost(input: {
  projectId: string;
  configId?: string;
  locationCode: number;
  devices: "desktop" | "mobile" | "both";
  serpDepth: number;
}) {
  const pricing = await getSerpPricing(input.locationCode);
  if (input.configId) {
    await getValidatedConfig(input.configId, input.projectId);
    const rows = await RankTrackingRepository.getKeywordsForConfig(
      input.configId,
    );
    if (rows.length) {
      const cost = quoteRankCheck(
        pricing,
        rows.map((row) => row.keyword),
        input,
      );
      return {
        keywordCount: rows.length,
        perCheck: cost.costUsd,
        perScheduledCheck: cost.costUsd,
      };
    }
  }
  // The form shows a single plain keyword and a 50-keyword monthly example.
  return {
    keywordCount: 0,
    perCheck: quoteRankCheck(pricing, [""], input).costUsd,
    perScheduledCheck: quoteRankCheck(
      pricing,
      Array<string>(50).fill(""),
      input,
    ).costUsd,
  };
}

export async function getValidatedConfig(configId: string, projectId: string) {
  const config = await RankTrackingRepository.getConfigById({
    configId,
    projectId,
  });
  if (!config) {
    throw new AppError("NOT_FOUND", "Rank tracking config not found");
  }
  return config;
}

function scheduledApprovalError(
  scheduleInterval: "daily" | "weekly" | "monthly",
  estimate: ReturnType<typeof estimateScheduledRankCheckCredits>,
) {
  return new AppError(
    "VALIDATION_ERROR",
    `Adding these keywords would make each ${scheduleInterval} scheduled check cost up to ${estimate.costCredits} credits including retries (~$${estimate.costUsd.toFixed(4)} per check; up to ~${estimate.monthlyCostCredits} credits/month). Call estimate_rank_tracker_cost with additionalKeywords, show the recurring estimate to the user, then retry with maxEstimatedScheduledCheckCredits set to the approved per-check estimate.`,
  );
}

async function prepareCopiedKeywords(input: {
  sourceConfigId: string;
  targetConfigId: string;
  targetLanguageCode: string;
  projectId: string;
  organizationId: string;
  loadExistingTargetKeywords: boolean;
}) {
  const {
    sourceConfigId,
    targetConfigId,
    targetLanguageCode,
    projectId,
    organizationId,
    loadExistingTargetKeywords,
  } = input;
  const sourceConfig = await getValidatedConfig(sourceConfigId, projectId);
  if (sourceConfig.id === targetConfigId) {
    return {
      rows: [] as (typeof rankTrackingKeywords.$inferInsert)[],
      overLimit: undefined,
    };
  }

  const [sourceKeywords, existing] = await Promise.all([
    RankTrackingRepository.getKeywordsForConfig(sourceConfigId),
    loadExistingTargetKeywords
      ? RankTrackingRepository.getKeywordsForConfig(targetConfigId)
      : Promise.resolve([]),
  ]);
  if (sourceKeywords.length === 0) {
    return {
      rows: [] as (typeof rankTrackingKeywords.$inferInsert)[],
      overLimit: undefined,
    };
  }

  const existingKeywords = new Set(existing.map((kw) => kw.keyword));
  const seen = new Set<string>();
  const newRows: (typeof rankTrackingKeywords.$inferInsert)[] = [];

  for (const source of sourceKeywords) {
    const normalized = source.matchCase
      ? source.keyword
      : source.keyword.toLocaleLowerCase(targetLanguageCode);
    if (
      normalized &&
      !seen.has(normalized) &&
      !existingKeywords.has(normalized) &&
      (source.matchCase || !existingKeywords.has(source.keyword.toLowerCase()))
    ) {
      seen.add(normalized);
      // Metrics are location-scoped, so leave them blank for the target's
      // refresh instead of leaking source-location volume or CPC.
      newRows.push({
        id: crypto.randomUUID(),
        configId: targetConfigId,
        keyword: normalized,
        matchCase: source.matchCase,
        pinnedAt: source.pinnedAt,
      });
    }
  }

  const limit = await keywordLimit(
    organizationId,
    existing.length + newRows.length,
  );
  const rows = newRows.slice(0, Math.max(0, limit - existing.length));
  const overLimit =
    rows.length < newRows.length
      ? { limit, notAdded: newRows.length - rows.length }
      : undefined;

  return { rows, overLimit };
}

export async function requireRankCheckAccess(organizationId: string) {
  if (!(await isHostedServerAuthMode())) return;
  if (await customerHasPaidPlan(organizationId)) return;
  throw new AppError(
    "PAYMENT_REQUIRED",
    "Rank checks need a paid OpenSEO plan, and this account doesn't have one.",
  );
}

async function refreshKeywordMetrics(
  configId: string,
  projectId: string,
  billingCustomer: BillingCustomerContext,
): Promise<{ updated: number }> {
  const config = await getValidatedConfig(configId, projectId);
  await requireRankCheckAccess(billingCustomer.organizationId);
  const keywords = await RankTrackingRepository.getKeywordsForConfig(configId);
  if (keywords.length === 0) return { updated: 0 };

  const countryCode = getKeywordDataCountryCode(config);
  const client = createDataforseoClient(billingCustomer);
  const lower = (text: string) => text.toLocaleLowerCase(config.languageCode);
  const metrics = await fetchKeywordMetricsForList(client, {
    // The keyword-data APIs are case-insensitive and echo keywords back
    // lowercased, so ask in lowercase. A match-case keyword can sit next to
    // its lowercase twin; both then map to the same metrics row and the
    // request carries no duplicates.
    keywords: [...new Set(keywords.map((kw) => lower(kw.keyword)))],
    locationCode: countryCode,
    // Trackers can pair any SERP language with any country; the keyword-data
    // APIs only serve the country's own languages.
    languageCode: resolveKeywordDataLanguage(countryCode, config.languageCode),
    // Local configs get volume/CPC scoped to the tracked city; national
    // numbers can overstate local demand by orders of magnitude.
    locationName: config.locationName ?? undefined,
    creditFeature: "rank_tracking",
  });
  const byKeyword = new Map(
    metrics.map((metric) => [lower(metric.keyword), metric]),
  );

  const now = new Date().toISOString();
  const updates = keywords
    .map((kw) => {
      const metric = byKeyword.get(lower(kw.keyword));
      if (!metric) return null;
      // Rank tracking only tracks volume / difficulty / CPC.
      return {
        id: kw.id,
        searchVolume: metric.searchVolume,
        keywordDifficulty: metric.keywordDifficulty,
        cpc: metric.cpc,
        metricsFetchedAt: now,
      };
    })
    .filter((u): u is NonNullable<typeof u> => u !== null);

  if (updates.length === 0) return { updated: 0 };
  await RankTrackingRepository.updateKeywordMetrics(updates);
  return { updated: updates.length };
}

export const RankTrackingKeywordService = {
  previewCost,
  addKeywords,
  prepareCopiedKeywords,
  removeKeywords,
  setKeywordsPinned,
  estimateCost,
  refreshKeywordMetrics,
};
