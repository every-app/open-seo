export const RANK_DEVICES = ["desktop", "mobile"] as const;
export const RANK_DEVICE_OPTIONS = ["both", ...RANK_DEVICES] as const;
export const RANK_SCHEDULE_INTERVALS = [
  "daily",
  "weekly",
  "monthly",
  "manual",
] as const;
