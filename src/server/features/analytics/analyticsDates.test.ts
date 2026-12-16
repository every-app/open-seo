import { describe, expect, it } from "vitest";
import { dayRangeMs } from "@/server/features/analytics/analyticsDates";

describe("dayRangeMs", () => {
  it.each([
    // Clocks spring forward at midnight: the day starts at 01:00.
    ["America/Santiago", "2026-09-06", "2026-09-06T04:00:00Z"],
    ["America/Havana", "2026-03-08", "2026-03-08T05:00:00Z"],
    // Clocks spring forward at 02:00: the day still starts at 00:00.
    ["America/New_York", "2026-03-08", "2026-03-08T05:00:00Z"],
  ])("starts %s's %s at its first instant", (timeZone, date, start) => {
    const range = dayRangeMs({ startDate: date, endDate: date }, timeZone);
    expect(range.startAt).toBe(Date.parse(start));
  });
});
