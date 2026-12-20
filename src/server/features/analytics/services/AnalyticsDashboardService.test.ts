import { afterEach, expect, it, vi } from "vitest";
import { AnalyticsProvider } from "@/shared/analytics";
import { makeGa4ReportResult } from "@/server/features/ga4/services/ga4-test-fixtures";
import { AnalyticsDashboardService } from "./AnalyticsDashboardService";

const mocks = vi.hoisted(() => ({ active: vi.fn(), runReport: vi.fn() }));
vi.mock("@/server/features/analytics/analyticsProviderAdapters", () => ({
  ANALYTICS_PROVIDER_ADAPTERS: {},
}));
vi.mock("./AnalyticsConnectionService", () => ({
  AnalyticsConnectionService: { getProjectAnalytics: mocks.active },
}));
vi.mock("@/server/features/ga4/services/Ga4ReportingService", () => ({
  Ga4ReportingService: { runReport: mocks.runReport },
}));

const input = {
  projectId: "project_1",
  view: "source_medium",
  days: 7,
  channel: "organic_search",
  page: 2,
} as const;

afterEach(() => vi.useRealTimers());

it("does not read GA4 when the project uses another provider", async () => {
  mocks.active.mockResolvedValueOnce({ provider: AnalyticsProvider.Umami });
  expect(await AnalyticsDashboardService.getGa4Details(input)).toBeNull();
  expect(mocks.runReport).not.toHaveBeenCalled();
});

it("pages acquisition across all traffic through yesterday in the property's time zone", async () => {
  vi.useFakeTimers().setSystemTime(new Date("2026-03-10T01:00:00Z"));
  mocks.active.mockResolvedValueOnce({
    provider: AnalyticsProvider.GoogleAnalytics,
    timeZone: "America/New_York",
  });
  mocks.runReport.mockResolvedValueOnce(
    makeGa4ReportResult({
      totalRowCount: 51,
      reportMetadata: { hasLimitedData: true },
    }),
  );
  const result = await AnalyticsDashboardService.getGa4Details(input);
  expect(mocks.active).toHaveBeenCalledWith(input.projectId);
  expect(mocks.runReport).toHaveBeenCalledWith({
    projectId: input.projectId,
    kind: "traffic_acquisition",
    acquisitionBreakdown: "source_medium",
    channel: "all",
    startDate: "2026-03-02",
    endDate: "2026-03-08",
    offset: 25,
    limit: 25,
  });
  expect(result).toMatchObject({ pages: 3, total: 51, limited: true });
});
