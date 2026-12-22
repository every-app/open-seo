import { expect, it } from "vitest";
import {
  DeclineState,
  NotificationKind,
  shiftSearchDate,
} from "@/shared/notifications";
import { compareSearchWeeks } from "./searchChanges";

function weeks(current: number, prior = 10, peak = 10) {
  return Array.from({ length: 28 }, (_, day) => ({
    keys: [shiftSearchDate("2026-04-01", -day)],
    clicks: day < 7 ? current : day < 14 ? prior : peak,
  }));
}

it("requires consecutive complete drops and two normal checks before another alert", () => {
  let state: Parameters<typeof compareSearchWeeks>[2] = null;
  function check(day: number, clicks: number) {
    const date = shiftSearchDate("2026-04-01", day);
    const rows = weeks(clicks).map((row) => ({
      ...row,
      keys: [shiftSearchDate(row.keys[0], day)],
    }));
    const result = compareSearchWeeks(rows, date, state);
    state = result?.checkpoint ?? null;
    return result?.event?.kind;
  }
  expect(check(0, 5)).toBeUndefined();
  expect(check(2, 5)).toBeUndefined();
  expect(check(3, 5)).toBe(NotificationKind.Decline);
  expect(check(4, 10)).toBeUndefined();
  expect(check(5, 5)).toBeUndefined();
  expect(check(6, 5)).toBeUndefined();
  check(7, 10);
  check(8, 10);
  check(9, 5);
  expect(check(10, 5)).toBe(NotificationKind.Decline);
});

it("distinguishes missing data from a reported zero, and ignores small changes", () => {
  const compare = (rows: ReturnType<typeof weeks>) =>
    compareSearchWeeks(rows, "2026-04-01", null);
  expect(compare(weeks(0).slice(1))).toBeNull();
  expect(compare(weeks(0))?.checkpoint.decline).toBe(DeclineState.Pending);
  expect(compare(weeks(0, 7))?.checkpoint.decline).toBe(DeclineState.Watching);
  expect(compare(weeks(13))?.event).toBeNull();
  expect(compare(weeks(34, 30))?.event).toBeNull();
});

it("only celebrates a new four-week high and observes the win cooldown", () => {
  const compare = (
    rows: ReturnType<typeof weeks>,
    lastWin: string | null = null,
  ) =>
    compareSearchWeeks(rows, "2026-04-01", {
      lastWin,
      endDate: "2026-03-31",
      decline: DeclineState.Watching,
    })?.event;
  expect(compare(weeks(15, 10, 15))).toBeNull();
  expect(compare(weeks(15).slice(0, 27))).toBeNull();
  expect(compare(weeks(15), "2026-03-05")).toBeNull();
  expect(compare(weeks(15), "2026-03-04")).toMatchObject({
    kind: NotificationKind.Win,
    clicks: 105,
    previousClicks: 70,
  });
});
