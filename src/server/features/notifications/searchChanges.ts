import {
  DeclineState,
  NotificationKind,
  shiftSearchDate,
} from "@/shared/notifications";
import type { GscSearchAnalyticsRow } from "@/server/lib/gscClient";

type Checkpoint = {
  endDate: string;
  decline: DeclineState;
  lastWin: string | null;
};

export function compareSearchWeeks(
  rows: Pick<GscSearchAnalyticsRow, "keys" | "clicks">[],
  endDate: string,
  previous: Checkpoint | null,
) {
  const days = new Map(rows.map((row) => [row.keys?.[0], row.clicks]));
  function week(offset: number) {
    let total = 0;
    for (let i = offset; i < offset + 7; i++) {
      const value = days.get(shiftSearchDate(endDate, -i));
      // Google can omit dates. Never turn an unknown day into a zero.
      if (value === undefined) return null;
      total += value;
    }
    return total;
  }
  const clicks = week(0),
    previousClicks = week(7);
  if (clicks === null || previousClicks === null) return null;
  const delta = clicks - previousClicks;
  const significant =
    previousClicks >= 50 && Math.abs(delta) >= Math.max(25, previousClicks / 4);
  const down = significant && delta < 0;
  const consecutive = previous?.endDate === shiftSearchDate(endDate, -1);
  const active =
    previous?.decline === DeclineState.Active ||
    previous?.decline === DeclineState.Recovering;
  let decline = DeclineState.Watching;
  let lastWin = previous?.lastWin ?? null;
  let kind: NotificationKind.Decline | NotificationKind.Win | undefined;
  if (down) {
    if (active) decline = DeclineState.Active;
    else if (consecutive && previous.decline === DeclineState.Pending) {
      decline = DeclineState.Active;
      kind = NotificationKind.Decline;
    } else decline = DeclineState.Pending;
  } else {
    if (
      active &&
      !(consecutive && previous.decline === DeclineState.Recovering)
    )
      decline = DeclineState.Recovering;
    if (
      significant &&
      delta > 0 &&
      (!lastWin || lastWin <= shiftSearchDate(endDate, -28))
    ) {
      const third = week(14),
        fourth = week(21);
      if (
        third !== null &&
        fourth !== null &&
        clicks > Math.max(third, fourth)
      ) {
        kind = NotificationKind.Win;
        lastWin = endDate;
      }
    }
  }
  return {
    checkpoint: { endDate, decline, lastWin },
    event: kind ? { kind, clicks, previousClicks, endDate } : null,
  };
}
