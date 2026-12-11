import { describe, expect, it } from "vitest";
import { getWeeklyReportWeek } from "./weeklyReportWindow";

describe("getWeeklyReportWeek", () => {
  it("opens Monday 15:00 UTC for a day, over the week ending three days before", () => {
    const week = {
      weekStart: "2026-12-07",
      range: { startDate: "2026-11-28", endDate: "2026-12-04" },
      previousRange: { startDate: "2026-11-21", endDate: "2026-11-27" },
    };
    expect(getWeeklyReportWeek(new Date("2026-12-07T14:59:59Z"))).toBeNull();
    expect(getWeeklyReportWeek(new Date("2026-12-07T15:00:00Z"))).toEqual(week);
    // A late tick on Tuesday covers the same dates.
    expect(getWeeklyReportWeek(new Date("2026-12-08T14:59:59Z"))).toEqual(week);
    expect(getWeeklyReportWeek(new Date("2026-12-08T15:00:00Z"))).toBeNull();
    expect(getWeeklyReportWeek(new Date("2026-12-13T15:00:00Z"))).toBeNull();
  });
});
