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
