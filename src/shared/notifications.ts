export enum NotificationKind {
  Audit = "audit",
  Decline = "decline",
  Win = "win",
}

export enum DeclineState {
  Watching = "watching",
  Pending = "pending",
  Active = "active",
  Recovering = "recovering",
}

export function shiftSearchDate(day: string, delta: number) {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}
