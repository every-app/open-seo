import { clampSerpDepth } from "@/server/lib/serp-results";
import { env } from "cloudflare:workers";
import { sortBy } from "remeda";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { RankTrackingRepository } from "@/server/features/rank-tracking/repositories/RankTrackingRepository";
import { assertSerpLocationNameAccepted } from "@/server/lib/dataforseo/serp-location-validate";
import { AppError } from "@/server/lib/errors";
import {
  resolveRankCheckSerpPlan,
  type SerpProvider,
} from "@/server/lib/serp-provider";
import type {
  RankCheckScheduleTime,
  RankTrackingConfig,
  RankCheckTriggerResult,
} from "@/types/schemas/rank-tracking";
import {
  beginRankCheckRun,
  reconcileActiveRankCheckRun,
} from "./rankCheckRunGuards";
import {
  isRankCheckDelayed,
  isScheduledCheckQueued,
  MAX_CONFIGS_PER_PROJECT,
  rankCheckCostApprovalError,
} from "@/shared/rank-tracking";
import { resolveNextCheckAt } from "./configSchedule";
import { getIsoCountryCode, resolveMarket } from "@/shared/keyword-locations";
import { getLatestResults } from "./rankTrackingResults";
import { toRankTrackingTimestamp } from "@/server/features/rank-tracking/rankTrackingTimestamps";
import {
  getValidatedConfig,
  RankTrackingKeywordService,
  requireRankCheckAccess,
} from "./RankTrackingKeywordService";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

type CreateConfigInput = {
  /** null means the user only approved an empty, brand-new tracker. */
  reviewedTracker?: { id: string; keywordIds: string[] } | null;
  projectId: string;
  projectMarket: { locationCode: number; languageCode: string };
  domain: string;
  locationCode?: number;
  languageCode?: string;
  locationName?: string;
  devices?: RankTrackingConfig["devices"];
  serpDepth: number;
  scheduleInterval?: RankTrackingConfig["scheduleInterval"];
  scheduleTime?: RankCheckScheduleTime;
};

async function saveConfig(
  input: CreateConfigInput & {
    copyKeywordsFrom?: { configId: string; organizationId: string };
  },
) {
  const normalizedDomain = normalizeDomain(input.domain);

  const { locationCode, languageCode } = resolveMarket(
    input,
    input.projectMarket,
  );
  const scheduleInterval = input.scheduleInterval ?? "weekly";
  const nextCheckAt = resolveNextCheckAt(scheduleInterval, input.scheduleTime);

  const locationName = input.locationName ?? null;
  // Before the duplicate/limit checks so an unusable location name is the
  // error the caller sees.
  if (locationName) {
    await assertSerpLocationNameAccepted({
      locationName,
      languageCode,
      countryCode: getIsoCountryCode(locationCode),
    });
  }

  const existing = await RankTrackingRepository.getConfigByProjectDomainMarket(
    input.projectId,
    normalizedDomain,
    locationCode,
    languageCode,
    locationName,
  );
  const reviewed = input.reviewedTracker;
  if (reviewed !== undefined && reviewed?.id !== existing?.id) {
    throw new AppError("CONFLICT", "The tracker changed. Review it again.");
  }
  // The (project, domain, location, language) row still exists when a domain is
  // archived — archiving only flips isActive to false. So re-adding an
  // archived domain reactivates that row (keeping its keyword/ranking
  // history) with the freshly chosen settings, rather than colliding with
  // the unique index. An already-active row is a genuine duplicate.
  if (existing?.isActive) {
    throw new AppError(
      "VALIDATION_ERROR",
      locationName
        ? "This domain + city + language combination is already being tracked"
        : "This domain + country + language combination is already being tracked",
    );
  }

  // Enforced for reactivations too, not just new rows — otherwise archiving
  // and re-adding domains would push a project past the active-config cap.
  const allConfigs = await RankTrackingRepository.getConfigsForProject(
    input.projectId,
  );
  if (allConfigs.length >= MAX_CONFIGS_PER_PROJECT) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Maximum ${MAX_CONFIGS_PER_PROJECT} tracked domains per project`,
    );
  }

  const targetConfigId = existing?.id ?? crypto.randomUUID();
  // Prepare and validate copied keywords before writing anything so a failure
  // never leaves a newly created or reactivated config without its keywords.
  const copied = input.copyKeywordsFrom
    ? await RankTrackingKeywordService.prepareCopiedKeywords({
        sourceConfigId: input.copyKeywordsFrom.configId,
        targetConfigId,
        targetLanguageCode: languageCode,
        projectId: input.projectId,
        organizationId: input.copyKeywordsFrom.organizationId,
        loadExistingTargetKeywords: Boolean(existing),
      })
    : { rows: [], overLimit: undefined };

  const settings = {
    isActive: true,
    devices: input.devices ?? "both",
    serpDepth: input.serpDepth,
    scheduleInterval,
    nextCheckAt,
    // Drop any stale skip reason from before it was archived so the
    // re-added domain doesn't surface an outdated warning.
    lastSkipReason: null,
  };
  if (existing) {
    if (copied.rows.length > 0) {
      await RankTrackingRepository.reactivateConfigWithKeywords(
        existing.id,
        input.projectId,
        settings,
        copied.rows,
      );
    } else {
      await RankTrackingRepository.updateConfig(existing.id, input.projectId, {
        ...settings,
        reactivation: reviewed
          ? { domain: normalizedDomain, keywordIds: reviewed.keywordIds }
          : undefined,
      });
    }

    return {
      config: await getValidatedConfig(existing.id, input.projectId),
      copiedKeywords: copied.rows.length,
      overLimit: copied.overLimit,
    };
  }

  const config: RankTrackingConfig = {
    id: targetConfigId,
    projectId: input.projectId,
    domain: normalizedDomain,
    locationCode,
    languageCode,
    locationName,
    ...settings,
    lastCheckedAt: null,
    createdAt: toRankTrackingTimestamp(new Date()),
  };

  if (copied.rows.length > 0) {
    await RankTrackingRepository.createConfigWithKeywords(config, copied.rows);
  } else {
    await RankTrackingRepository.createConfig(config);
  }

  return {
    config,
    copiedKeywords: copied.rows.length,
    overLimit: copied.overLimit,
  };
}

async function createConfig(input: CreateConfigInput) {
  const { config } = await saveConfig(input);
  return config;
}

async function createConfigWithCopiedKeywords(
  input: CreateConfigInput & {
    copyKeywordsFrom?: { configId: string; organizationId: string };
  },
) {
  return saveConfig(input);
}

async function updateConfig(
  configId: string,
  projectId: string,
  input: {
    domain?: string;
    locationCode?: number;
    languageCode?: string;
    locationName?: string | null;
    devices?: RankTrackingConfig["devices"];
    serpDepth?: number;
    scheduleInterval?: RankTrackingConfig["scheduleInterval"];
    scheduleTime?: RankCheckScheduleTime;
    isActive?: boolean;
  },
) {
  const { scheduleTime, locationCode, languageCode, locationName, ...fields } =
    input;
  const updates: typeof fields & { nextCheckAt?: string | null } = {};
  const existing = await getValidatedConfig(configId, projectId);

  // Changing a tracker's market mixes history across different SERPs, so refuse
  // it here even if a caller bypasses the locked UI. Resending the existing
  // values unchanged is allowed so in-flight clients stay compatible.
  const marketChanged =
    (locationCode !== undefined && locationCode !== existing.locationCode) ||
    (languageCode !== undefined && languageCode !== existing.languageCode) ||
    (locationName !== undefined && locationName !== existing.locationName);
  if (marketChanged) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Location and language can't be changed on an existing tracker. Add a new location to track somewhere else.",
    );
  }

  if (input.domain !== undefined)
    updates.domain = normalizeDomain(input.domain);
  if (input.devices !== undefined) updates.devices = input.devices;
  if (
    input.serpDepth !== undefined &&
    input.serpDepth !== clampSerpDepth(existing.serpDepth)
  )
    updates.serpDepth = input.serpDepth;
  if (input.isActive !== undefined) updates.isActive = input.isActive;

  const scheduleInterval = input.scheduleInterval ?? existing.scheduleInterval;
  // The config modal resends the interval on every save, so only move the
  // anchor when the schedule really changed — otherwise editing, say, devices
  // would re-randomize the run time.
  if (
    scheduleTime ||
    scheduleInterval !== existing.scheduleInterval ||
    (scheduleInterval !== "manual" && !existing.nextCheckAt)
  ) {
    updates.scheduleInterval = scheduleInterval;
    updates.nextCheckAt = resolveNextCheckAt(scheduleInterval, scheduleTime);
  }

  if (Object.keys(updates).length === 0) return;
  await RankTrackingRepository.updateConfig(configId, projectId, updates);
}

// ---------------------------------------------------------------------------
// Trigger a manual check
// ---------------------------------------------------------------------------

async function triggerCheck(input: {
  configId: string;
  projectId: string;
  billingCustomer: BillingCustomerContext;
  keywordIds?: string[];
  maxCostCredits?: number;
}): Promise<RankCheckTriggerResult> {
  const config = await getValidatedConfig(input.configId, input.projectId);

  await requireRankCheckAccess(input.billingCustomer.organizationId);

  const keywords = await RankTrackingRepository.getKeywordsForConfig(config.id);
  if (keywords.length === 0) {
    throw new AppError(
      "INTERNAL_ERROR",
      "No keywords to track. Add keywords to this domain first.",
    );
  }

  let serpProvider: SerpProvider | undefined;
  if (input.maxCostCredits != null) {
    const plan = await resolveRankCheckSerpPlan(
      config,
      keywords.map((kw) => kw.keyword),
      input.maxCostCredits,
    );
    if (plan.costCredits > input.maxCostCredits) {
      throw new AppError(
        "VALIDATION_ERROR",
        rankCheckCostApprovalError(plan.costCredits, input.maxCostCredits),
      );
    }
    serpProvider = plan.serpProvider;
  }

  return beginRankCheckRun({
    workflow: env.RANK_CHECK_WORKFLOW,
    config,
    projectId: input.projectId,
    billingCustomer: {
      userId: input.billingCustomer.userId,
      userEmail: input.billingCustomer.userEmail,
      organizationId: input.billingCustomer.organizationId,
      projectId: input.billingCustomer.projectId,
    },
    keywordsTotal: input.keywordIds ? input.keywordIds.length : keywords.length,
    keywordIds: input.keywordIds,
    serpProvider,
    maxCostCredits: input.maxCostCredits,
    trigger: "manual",
    workflowStartErrorMessage: "Failed to start rank check workflow",
  });
}

// A scheduled check this close covers the same keywords, so an automatic
// check now would bill the customer twice within the hour.
const AUTO_CHECK_SCHEDULE_WINDOW_MS = 60 * 60_000;

// The check that follows adding a domain or keywords, as opposed to the user
// pressing "Check Now" — so it yields to an imminent scheduled check.
async function triggerAutoCheck(input: {
  configId: string;
  projectId: string;
  billingCustomer: BillingCustomerContext;
  keywordIds?: string[];
}): Promise<
  | RankCheckTriggerResult
  | { ok: false; reason: "scheduled_soon" | "no_keywords" }
> {
  const config = await getValidatedConfig(input.configId, input.projectId);
  const msUntilScheduled = config.nextCheckAt
    ? new Date(config.nextCheckAt).getTime() - Date.now()
    : Infinity;
  if (msUntilScheduled <= AUTO_CHECK_SCHEDULE_WINDOW_MS) {
    // A free plan must not be told to wait for a scheduled check that the
    // scheduler will skip. The other path checks access in triggerCheck.
    await requireRankCheckAccess(input.billingCustomer.organizationId);
    return { ok: false, reason: "scheduled_soon" };
  }
  // A brand-new domain has no keywords yet; a re-added archived one keeps its.
  const counts = await RankTrackingRepository.getKeywordCountsForConfigs([
    config.id,
  ]);
  if (!counts.get(config.id)) return { ok: false, reason: "no_keywords" };
  return triggerCheck(input);
}

async function getLatestRun(configId: string, projectId: string) {
  await getValidatedConfig(configId, projectId);
  const run = await RankTrackingRepository.getLatestRunForConfig(configId);
  if (!run) return null;

  // If the DB says the run is still active, check the workflow instance.
  // We only report staleness here — the next call to beginRankCheckRun will
  // mark a stale blocker as failed before retrying its insert. Mutating from
  // this read path caused a race where the original workflow kept running
  // while a replacement was started.
  const reconciliation = await reconcileActiveRankCheckRun(run);
  if (reconciliation) return formatRun(run, reconciliation.errorMessage);

  return formatRun(run);
}

// ---------------------------------------------------------------------------
// MCP/browser read models and access policy
// ---------------------------------------------------------------------------

/**
 * The project's trackers, oldest first, except that the project's own site
 * comes first when it has a tracker: it is the one a reader expects to see.
 */
async function getConfigs(projectId: string, projectDomain: string | null) {
  const [configs, running] = await Promise.all([
    RankTrackingRepository.getConfigsForProject(projectId),
    RankTrackingRepository.getConfigIdsWithActiveRun(projectId),
  ]);
  const now = Date.now();
  const trackers = configs.map((config) => ({
    ...config,
    scheduledCheckQueued: isScheduledCheckQueued(
      config,
      running.has(config.id),
      now,
    ),
  }));
  const ownDomain = projectDomain ? bareDomain(projectDomain) : "";
  if (!ownDomain) return trackers;
  return sortBy(trackers, (config) => (config.domain === ownDomain ? 0 : 1));
}

async function getTracker(configId: string, projectId: string) {
  const config = await getValidatedConfig(configId, projectId);
  const results = await getLatestResults(configId, projectId);
  return {
    config: { ...config, serpDepth: clampSerpDepth(config.serpDepth) },
    results,
  };
}

/**
 * Position history for one device over a tracker's last `runLimit` completed
 * full runs, plus the keywords it currently tracks so callers can name rows.
 */
async function getPositionHistory(input: {
  configId: string;
  projectId: string;
  /** Defaults to desktop, or mobile for a mobile-only tracker. */
  device?: "desktop" | "mobile";
  runLimit: number;
}) {
  // The project-scoped config lookup is the authorization gate for the
  // configId-keyed reads, so it runs first.
  const config = await getValidatedConfig(input.configId, input.projectId);
  const device =
    input.device ?? (config.devices === "mobile" ? "mobile" : "desktop");
  if (config.devices !== "both" && config.devices !== device) {
    throw new AppError(
      "VALIDATION_ERROR",
      `This tracker only checks ${config.devices}.`,
    );
  }
  const [keywords, cells] = await Promise.all([
    RankTrackingRepository.getKeywordsForConfig(input.configId),
    RankTrackingRepository.getPositionMatrix(
      input.configId,
      device,
      input.runLimit,
    ),
  ]);
  return { config, device, keywords, cells };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function normalizeDomain(domain: string): string {
  const d = bareDomain(domain);
  if (!d) {
    throw new AppError("INTERNAL_ERROR", "Invalid domain");
  }
  return d;
}

/** The hostname part of a domain or URL, as trackers store it; "" if none. */
function bareDomain(domain: string): string {
  let d = domain.trim().toLowerCase();
  // Strip protocol
  d = d.replace(/^https?:\/\//, "");
  // Strip path, query string, and fragment
  d = d.replace(/[/?#].*$/, "");
  // Strip trailing slash
  d = d.replace(/\/+$/, "");
  // Strip www. prefix
  return d.replace(/^www\./, "");
}

type RunRow = NonNullable<
  Awaited<ReturnType<typeof RankTrackingRepository.getLatestRunForConfig>>
>;

function formatRun(run: RunRow, staleReason?: string) {
  return {
    id: run.id,
    status: run.status,
    keywordsTotal: run.keywordsTotal,
    keywordsChecked: run.keywordsChecked,
    isSubsetRun: run.isSubsetRun,
    errorMessage: run.errorMessage,
    startedAt: run.startedAt,
    completedAt: run.completedAt,
    isDelayed: isRankCheckDelayed(run),
    maybeStale: staleReason !== undefined,
    staleReason: staleReason ?? null,
  };
}

export const RankTrackingService = {
  createConfig,
  createConfigWithCopiedKeywords,
  updateConfig,
  addKeywords: RankTrackingKeywordService.addKeywords,
  removeKeywords: RankTrackingKeywordService.removeKeywords,
  triggerCheck,
  triggerAutoCheck,
  getLatestRun,
  estimateCost: RankTrackingKeywordService.estimateCost,
  refreshKeywordMetrics: RankTrackingKeywordService.refreshKeywordMetrics,
  getConfigs,
  getTracker,
  getPositionHistory,
  requireRankCheckAccess,
};
