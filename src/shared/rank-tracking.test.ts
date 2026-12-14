import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeNextCheckAt,
  estimateRankCheckCredits,
  isScheduledCheckQueued,
  keywordLimitMessage,
  keywordsPerConfigForPlan,
} from "./rank-tracking";

describe("rank tracking keyword limits", () => {
  it.each([
    [
      "base-plan",
      "This tracker is at its limit of 1,000 keywords. The Pro plan allows 2,500 per tracker and the Max plan 5,000.",
    ],
    [
      "pro-plan",
      "This tracker is at its limit of 2,500 keywords. The Max plan allows 5,000 per tracker.",
    ],
    ["agency-plan", "This tracker is at its limit of 5,000 keywords."],
  ])("tells a full tracker on %s which plans allow more", (planId, message) => {
    expect(keywordLimitMessage(keywordsPerConfigForPlan(planId))).toBe(message);
  });
});

describe("rank tracking cost estimates", () => {
  it.each([
    {
      keywordCount: 104,
      devices: "desktop" as const,
      depth: 10,
      costUsd: 0.31948,
      costCredits: 322,
    },
    {
      keywordCount: 1000,
      devices: "both" as const,
      depth: 40,
      costUsd: 13.056,
      costCredits: 13_080,
    },
  ])(
    "matches per-call billing for two queued reads of $keywordCount keywords",
    ({ keywordCount, devices, depth, costUsd, costCredits }) => {
      expect(
        estimateRankCheckCredits(
          Array.from({ length: keywordCount }, (_, i) => `kw ${i}`),
          devices,
          depth,
        ),
      ).toEqual({ costUsd, costCredits });
    },
  );
});

describe("rank tracking schedules", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("schedules new monthly configs for the end of the current month", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-15T12:00:00.000Z"));
    vi.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(0);

    expect(computeNextCheckAt("monthly")).toBe("2026-01-31T04:00:00.000Z");
  });

  it("moves new monthly configs to next month when this month's run time has passed", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-31T10:00:00.000Z"));
    vi.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(0);

    expect(computeNextCheckAt("monthly")).toBe("2026-02-28T04:00:00.000Z");
  });

  it("advances monthly schedules on month end until the next check is in the future", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-01T00:00:00.000Z"));
    expect(computeNextCheckAt("monthly", "2026-01-31T05:30:00.000Z")).toBe(
      "2026-02-28T05:30:00.000Z",
    );

    vi.setSystemTime(new Date("2026-03-10T00:00:00.000Z"));
    expect(computeNextCheckAt("monthly", "2026-01-31T05:30:00.000Z")).toBe(
      "2026-03-31T05:30:00.000Z",
    );
  });

  // 2026-01-31 is a Saturday; every weekly advance lands on a Saturday.
  it.each([
    ["daily", "2026-03-11T05:30:00.000Z"],
    ["weekly", "2026-03-14T05:30:00.000Z"],
  ] as const)(
    "preserves the time anchor for heavily overdue %s schedules",
    (frequency, expected) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-03-10T12:00:00.000Z"));

      expect(computeNextCheckAt(frequency, "2026-01-31T05:30:00.000Z")).toBe(
        expected,
      );
    },
  );

  it("starts a chosen time on its next occurrence", () => {
    vi.useFakeTimers();
    // A Tuesday.
    vi.setSystemTime(new Date("2026-03-10T12:00:00.000Z"));
    const sunday9pm = { weekday: 0, hour: 21, minute: 0 };
    const tuesday9am = { weekday: 2, hour: 9, minute: 0 };

    expect(computeNextCheckAt("weekly", null, sunday9pm)).toBe(
      "2026-03-15T21:00:00.000Z",
    );
    // Today's weekday but already past: a week out, not a run in the past.
    expect(computeNextCheckAt("weekly", null, tuesday9am)).toBe(
      "2026-03-17T09:00:00.000Z",
    );
    // A daily time still ahead runs later today.
    expect(computeNextCheckAt("daily", null, { hour: 21, minute: 15 })).toBe(
      "2026-03-10T21:15:00.000Z",
    );
  });

  it("converts a time chosen in a timezone, weekday included", () => {
    vi.useFakeTimers();
    // Late in the minute: the seconds must not leak into the offset.
    vi.setSystemTime(new Date("2026-03-10T12:00:45.000Z"));
    const sunday9pm = { weekday: 0, hour: 21, minute: 0 };

    // UTC-4 in March: Sunday 9 PM is Monday 01:00 UTC.
    expect(
      computeNextCheckAt("weekly", null, {
        ...sunday9pm,
        timeZone: "America/New_York",
      }),
    ).toBe("2026-03-16T01:00:00.000Z");
    // UTC+5:30: Sunday 9 PM is still Sunday in UTC.
    expect(
      computeNextCheckAt("weekly", null, {
        ...sunday9pm,
        timeZone: "Asia/Kolkata",
      }),
    ).toBe("2026-03-15T15:30:00.000Z");
  });

  it("keeps monthly on the user's last day when it is another UTC date", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-10T12:00:00.000Z"));
    // Feb 28, 9 PM in Los Angeles (UTC-8) is already March 1 in UTC.
    const losAngeles = computeNextCheckAt("monthly", null, {
      hour: 21,
      minute: 0,
      timeZone: "America/Los_Angeles",
    });
    expect(losAngeles).toBe("2026-03-01T05:00:00.000Z");
    // Feb 28, 1 AM in Kolkata (UTC+5:30) is still February 27 in UTC.
    const kolkata = computeNextCheckAt("monthly", null, {
      hour: 1,
      minute: 0,
      timeZone: "Asia/Kolkata",
    });
    expect(kolkata).toBe("2026-02-27T19:30:00.000Z");

    // Advancing keeps each anchor's relation to the month end.
    vi.setSystemTime(new Date("2026-03-02T12:00:00.000Z"));
    expect(computeNextCheckAt("monthly", losAngeles)).toBe(
      "2026-04-01T05:00:00.000Z",
    );
    expect(computeNextCheckAt("monthly", kolkata)).toBe(
      "2026-03-30T19:30:00.000Z",
    );
  });
});

describe("queued scheduled checks", () => {
  const now = Date.parse("2026-12-14T09:00:00.000Z");
  const due = {
    isActive: true,
    scheduleInterval: "weekly",
    nextCheckAt: "2026-12-14T08:30:00.000Z",
    lastSkipReason: null,
  } as const;

  it("is queued once a check is 15 minutes past its time and hasn't started", () => {
    expect(isScheduledCheckQueued(due, false, now)).toBe(true);
    // Between two scheduler ticks a due check hasn't been picked up yet.
    expect(
      isScheduledCheckQueued(
        { ...due, nextCheckAt: "2026-12-14T08:50:00.000Z" },
        false,
        now,
      ),
    ).toBe(false);
  });

  it.each([
    ["is running", due, true],
    ["was skipped", { ...due, lastSkipReason: "plan_required" }, false],
    ["is manual", { ...due, scheduleInterval: "manual" }, false],
    ["is archived", { ...due, isActive: false }, false],
  ] as const)("isn't queued when the tracker %s", (_case, tracker, running) => {
    expect(isScheduledCheckQueued(tracker, running, now)).toBe(false);
  });
});
