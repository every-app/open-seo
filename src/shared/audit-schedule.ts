import { renderingHoldCredits } from "./audit-rendering";
import { creditsForProviderUsd } from "./billing";

export enum AuditTrigger {
  Manual = "manual",
  Scheduled = "scheduled",
}

export const auditIntervals = ["manual", "weekly", "monthly"] as const;

export enum AuditSkipReason {
  PlanRequired = "plan_required",
  InsufficientCredits = "insufficient_credits",
  CapacityReached = "capacity_reached",
  RendererUnavailable = "renderer_unavailable",
  ProviderUnavailable = "provider_unavailable",
  InvalidSettings = "invalid_settings",
  StartFailed = "start_failed",
}

// DataForSEO OnPage Lighthouse live, per mobile or desktop request.
export const LIGHTHOUSE_LIVE_USD = 0.005;
export const LIGHTHOUSE_CHECKS = 20;
export const lighthouseCallCredits = creditsForProviderUsd(LIGHTHOUSE_LIVE_USD);

export function estimateAuditReservation(options: {
  maxPages: number;
  renderJavaScript: boolean;
  lighthouseStrategy: "auto" | "none";
}) {
  const rendering = options.renderJavaScript
    ? renderingHoldCredits(options.maxPages)
    : 0;
  const checks = options.lighthouseStrategy === "auto" ? LIGHTHOUSE_CHECKS : 0;
  return {
    rendering,
    checks,
    credits: rendering + checks * lighthouseCallCredits,
    units: options.maxPages + checks,
  };
}
