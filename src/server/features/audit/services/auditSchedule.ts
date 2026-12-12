import type { z } from "zod";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { AuditRepository } from "../repositories/AuditRepository";
import { AuditService } from "./AuditService";
import { AUDIT_LIMITS } from "./audit-capacity";
import { AppError } from "@/server/lib/errors";
import { FeatureFlag, isFeatureFlagOn } from "@/server/lib/featureFlags";
import { hasDataforseoAccess } from "@/server/lib/provider-access";
import { resolveNextCheckAt } from "@/server/features/rank-tracking/services/configSchedule";
import { excludePathsSchema } from "@/shared/audit-exclude-paths";
import type { saveAuditScheduleSchema } from "@/types/schemas/audit";

const schedules = AuditRepository.schedules;

export function readExcludePaths(value: string) {
  return excludePathsSchema.parse(JSON.parse(value));
}

export async function getSchedule(
  customer: BillingCustomerContext & { projectId: string },
  domain: string | null,
) {
  const { organizationId, projectId } = customer;
  const [schedule, usage, tier, paused, canRunLighthouse] = await Promise.all([
    schedules.get(projectId),
    AuditRepository.getAuditUsageForOrganization(organizationId, projectId),
    AuditService.resolveAuditLimitTier(customer),
    isFeatureFlagOn(FeatureFlag.PauseScheduledSiteAudits),
    hasDataforseoAccess(),
  ]);
  return {
    schedule: schedule
      ? { ...schedule, excludePaths: readExcludePaths(schedule.excludePaths) }
      : null,
    domain,
    paused,
    canRunLighthouse,
    tier,
    capacity:
      tier === "self_hosted"
        ? null
        : {
            used: usage.capacityUnits,
            limit: AUDIT_LIMITS[tier].maxCapacityUnits,
          },
  };
}

export async function saveSchedule(
  customer: BillingCustomerContext & { projectId: string },
  input: z.output<typeof saveAuditScheduleSchema>,
) {
  const identity = { projectId: customer.projectId, revision: input.revision };
  if (input.scheduleInterval === "manual") {
    if (!input.revision && !(await schedules.get(customer.projectId))) return;
    if (!(await schedules.save(identity, null))) throw new AppError("CONFLICT");
    return;
  }
  const current = await schedules.get(customer.projectId);
  if ((current?.revision ?? 0) !== input.revision)
    throw new AppError("CONFLICT");
  const nextRunAt =
    current?.scheduleInterval === input.scheduleInterval && !input.scheduleTime
      ? current.nextRunAt
      : resolveNextCheckAt(input.scheduleInterval, input.scheduleTime);
  if (!nextRunAt) throw new AppError("VALIDATION_ERROR");
  const limitTier = await AuditService.resolveAuditLimitTier(customer);
  const {
    startUrl,
    scope,
    excludePaths,
    maxPages,
    renderJavaScript,
    lighthouseStrategy,
  } = await AuditService.validateOptions({ ...input, limitTier });
  if (lighthouseStrategy === "auto" && !(await hasDataforseoAccess()))
    throw new AppError("DATAFORSEO_AUTH_FAILED");
  const saved = await schedules.save(identity, {
    startUrl,
    scope,
    excludePaths: JSON.stringify(excludePaths),
    maxPages,
    renderJavaScript,
    lighthouseStrategy,
    scheduleInterval: input.scheduleInterval,
    nextRunAt,
  });
  if (!saved) throw new AppError("CONFLICT");
}
