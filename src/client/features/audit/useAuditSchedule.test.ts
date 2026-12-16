import { expect, it, vi } from "vitest";
import { scheduleRefresh } from "./useAuditSchedule";

vi.mock("@/serverFunctions/audit", () => ({ getAuditSchedule: vi.fn() }));

it("refreshes overdue audits without overflowing the browser timer for month-end starts", () => {
  expect(scheduleRefresh(null)).toBe(false);
  expect(scheduleRefresh(new Date(Date.now() - 60_000).toISOString())).toBe(
    30_000,
  );
  expect(
    scheduleRefresh(new Date(Date.now() + 30 * 86_400_000).toISOString()),
  ).toBe(86_400_000);
});
