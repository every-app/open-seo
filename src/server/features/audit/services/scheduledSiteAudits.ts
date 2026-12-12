import {
  customerHasPaidPlan,
  getOrCreateOrganizationCustomer,
  getUsageCreditsRemaining,
  type BillingCustomerContext,
} from "@/server/billing/subscription";
import { sendCreditsExhaustedEvent } from "@/server/email/onboarding-drip";
import { AppError } from "@/server/lib/errors";
import { FeatureFlag, isFeatureFlagOn } from "@/server/lib/featureFlags";
import { hasDataforseoAccess } from "@/server/lib/provider-access";
import { isAuditRenderingAllowed } from "@/server/lib/audit/rendering-policy";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import {
  AuditSkipReason as Skip,
  estimateAuditReservation,
  lighthouseCallCredits,
} from "@/shared/audit-schedule";
import { computeNextCheckAt } from "@/shared/rank-tracking";
import { startAuditSchema } from "@/types/schemas/audit";
import { AuditRepository as repo } from "../repositories/AuditRepository";
import { AUDIT_LIMITS, SCHEDULED_AUDIT_LIMITS } from "./audit-capacity";
import { AuditService } from "./AuditService";
import { readExcludePaths } from "./auditSchedule";

const TICK_DEADLINE_MS = 120_000;
const RETRY_MS = 300_000;
const STARTS_PER_TICK = 2;
const RENDERED_PER_TICK = 1;

type Due = Awaited<ReturnType<typeof repo.schedules.listDue>>[number];

function optionsFor(schedule: Due["schedule"]) {
  try {
    return startAuditSchema.parse({
      ...schedule,
      excludePaths: readExcludePaths(schedule.excludePaths),
    });
  } catch {
    return null;
  }
}

// Rendering can span the two pools. Each subsequent Lighthouse request
// needs its entire hold in one of the remaining pools.
async function checkCredits(
  customer: BillingCustomerContext,
  reservation: ReturnType<typeof estimateAuditReservation>,
) {
  const { id } = await getOrCreateOrganizationCustomer(customer);
  const balance = await getUsageCreditsRemaining(id);
  const monthly = Math.max(0, balance.monthlyRemaining);
  const topup =
    Math.max(0, balance.topupRemaining) -
    Math.max(0, reservation.rendering - monthly);
  const calls =
    Math.floor(
      Math.max(0, monthly - reservation.rendering) / lighthouseCallCredits,
    ) + Math.floor(topup / lighthouseCallCredits);
  if (topup < 0 || calls < reservation.checks)
    return {
      reason: Skip.InsufficientCredits,
      notify: !balance.topupBudgetReached,
    };
  return null;
}

async function preflight(
  due: Due,
  customer: BillingCustomerContext,
  hosted: boolean,
  paid: (organizationId: string) => Promise<boolean>,
) {
  const { schedule, organizationId } = due;
  const usage = await repo.getAuditUsageForOrganization(
    organizationId,
    schedule.projectId,
  );
  if (
    usage.projectRunningCount ||
    usage.scheduledCount >= SCHEDULED_AUDIT_LIMITS.perOrganization
  )
    return { busy: true } as const;
  if (hosted && !(await paid(organizationId)))
    return { reason: Skip.PlanRequired };
  const options = optionsFor(schedule);
  if (!options) return { reason: Skip.InvalidSettings };
  const reservation = estimateAuditReservation(options);
  if (
    hosted &&
    usage.capacityUnits + reservation.units > AUDIT_LIMITS.paid.maxCapacityUnits
  ) {
    if (
      usage.retainedUnits + reservation.units >
      AUDIT_LIMITS.paid.maxCapacityUnits
    )
      return { reason: Skip.CapacityReached };
    return { busy: true } as const;
  }
  if (options.renderJavaScript && !(await isAuditRenderingAllowed()))
    return { reason: Skip.RendererUnavailable };
  if (reservation.checks && !(await hasDataforseoAccess()))
    return { reason: Skip.ProviderUnavailable };
  if (hosted && reservation.credits) {
    const denied = await checkCredits(customer, reservation);
    if (denied) return denied;
  }
  return { options };
}

function failureReason(error: unknown) {
  if (error instanceof AppError) {
    switch (error.code) {
      case "AUDIT_ALREADY_RUNNING":
      case "UPSTREAM_UNAVAILABLE":
        return null;
      case "AUDIT_RENDERING_UNAVAILABLE":
        return Skip.RendererUnavailable;
      case "AUDIT_CAPACITY_REACHED":
        return Skip.CapacityReached;
      case "INSUFFICIENT_CREDITS":
        return Skip.InsufficientCredits;
      case "VALIDATION_ERROR":
      case "CRAWL_TARGET_BLOCKED":
      case "AUDIT_PAGE_LIMIT_EXCEEDED":
        return Skip.InvalidSettings;
    }
  }
  return Skip.StartFailed;
}

export async function runScheduledSiteAudits() {
  if (await isFeatureFlagOn(FeatureFlag.PauseScheduledSiteAudits)) return;
  const now = Date.now();
  const deadline = now + TICK_DEADLINE_MS;
  const due = await repo.schedules.listDue(new Date().toISOString());
  if (!due.length) return;
  const hosted = await isHostedServerAuthMode();
  const plans = new Map<string, Promise<boolean>>();
  function paid(organizationId: string) {
    let plan = plans.get(organizationId);
    if (!plan) {
      plan = customerHasPaidPlan(organizationId, { retryDenied: true });
      plans.set(organizationId, plan);
    }
    return plan;
  }
  const stats = {
    due: due.length,
    oldest: due[0].schedule.nextRunAt,
    active: await repo.countRunningAudits(),
    launches: 0,
    started: 0,
    rendered: 0,
    deferred: 0,
    skipped: 0,
    errors: 0,
  };

  const countLaunch = (rendered: boolean) => {
    stats.launches++;
    if (rendered) stats.rendered++;
  };
  for (const row of due) {
    if (
      Date.now() >= deadline ||
      stats.launches >= STARTS_PER_TICK ||
      stats.active + stats.launches >= SCHEDULED_AUDIT_LIMITS.globalActive
    )
      break;
    const { schedule, organizationId } = row;
    const { projectId, nextRunAt: slot, scheduleInterval } = schedule;
    if (!slot || scheduleInterval === "manual") continue;
    if (schedule.renderJavaScript && stats.rendered >= RENDERED_PER_TICK)
      continue;
    const customer = {
      organizationId,
      projectId,
      userId: "system",
      userEmail: "system@openseo.so",
    };
    const defer = async (observed: Due["schedule"]) => {
      const restored = await repo.schedules.updateSlot(
        observed,
        organizationId,
        {
          nextRunAt: slot,
          retryAfter: new Date(now + RETRY_MS).toISOString(),
        },
      );
      if (restored) stats.deferred++;
    };
    try {
      let result;
      try {
        result = await preflight(row, customer, hosted, paid);
      } catch {
        console.error("site_audit:preflight_failed", { projectId, slot });
        stats.errors++;
        await defer(schedule);
        continue;
      }
      if (Date.now() >= deadline) break;
      if ("busy" in result) {
        await defer(schedule);
        continue;
      }
      const nextRunAt = computeNextCheckAt(scheduleInterval, slot);
      const claimed = await repo.schedules.updateSlot(
        schedule,
        organizationId,
        {
          nextRunAt,
          retryAfter: null,
          lastSkipReason: result.reason ?? null,
        },
      );
      if (!claimed) continue;
      if (result.reason) {
        stats.skipped++;
        console.info("site_audit:skipped", {
          projectId,
          slot,
          reason: result.reason,
        });
        if ("notify" in result && result.notify)
          await sendCreditsExhaustedEvent(customer);
        continue;
      }
      console.info("site_audit:claimed", { projectId, slot });
      let started;
      try {
        started = await AuditService.startAudit({
          ...result.options,
          actorUserId: customer.userId,
          billingCustomer: customer,
          limitTier: hosted ? "paid" : "self_hosted",
          scheduledFor: slot,
        });
      } catch (error) {
        const reason = failureReason(error);
        if (!reason) {
          await defer(claimed);
          continue;
        }
        if (reason === Skip.StartFailed) {
          // A lost reply can still mean work is running.
          countLaunch(schedule.renderJavaScript);
        }
        stats.skipped++;
        console.error("site_audit:launch_failed", { projectId, slot, reason });
        await repo.schedules.updateSlot(claimed, organizationId, {
          nextRunAt,
          lastSkipReason: reason,
        });
        continue;
      }
      countLaunch(schedule.renderJavaScript);
      stats.started++;
      console.info("site_audit:started", {
        projectId,
        slot,
        auditId: started.auditId,
      });
      await repo.schedules.updateSlot(claimed, organizationId, {
        nextRunAt,
        lastScheduledRunAt: new Date().toISOString(),
      });
    } catch {
      stats.errors++;
      console.error("site_audit:schedule_update_failed", { projectId, slot });
    }
  }
  console.info("site_audit:tick", stats);
}
