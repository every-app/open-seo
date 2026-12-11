import { beforeEach, expect, it, vi } from "vitest";
import { AnalyticsConnectionService } from "@/server/features/analytics/services/AnalyticsConnectionService";
import { AnalyticsProvider } from "@/shared/analytics";

const mocks = vi.hoisted(() => ({
  chosen: vi.fn(),
  ga4: vi.fn(),
  posthog: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/features/projects/repositories/ProjectRepository", () => ({
  ProjectRepository: { getAnalyticsProvider: mocks.chosen },
}));
vi.mock("@/server/features/ga4/repositories/Ga4ConnectionRepository", () => ({
  Ga4ConnectionRepository: { getByProjectId: mocks.ga4 },
}));
vi.mock(
  "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository",
  () => ({
    AnalyticsKeyConnectionRepository: { getByProjectId: mocks.posthog },
  }),
);

beforeEach(() => {
  mocks.chosen.mockResolvedValue(null);
  mocks.ga4.mockResolvedValue(null);
  mocks.posthog.mockResolvedValue(null);
});

it.each([
  {
    case: "the chosen provider while it is connected",
    chosen: AnalyticsProvider.GoogleAnalytics,
    ga4: true,
    posthog: true,
    active: AnalyticsProvider.GoogleAnalytics,
  },
  {
    case: "another connected provider once the chosen one is gone",
    chosen: AnalyticsProvider.GoogleAnalytics,
    ga4: false,
    posthog: true,
    active: AnalyticsProvider.PostHog,
  },
  {
    case: "nothing when no provider is connected",
    chosen: AnalyticsProvider.PostHog,
    ga4: false,
    posthog: false,
    active: undefined,
  },
])("reads $case", async ({ chosen, ga4, posthog, active }) => {
  mocks.chosen.mockResolvedValue(chosen);
  if (ga4)
    mocks.ga4.mockResolvedValue({
      propertyDisplayName: "Example",
      propertyTimeZone: "UTC",
    });
  if (posthog)
    mocks.posthog.mockResolvedValue({ siteName: "Example", timeZone: "UTC" });

  const analytics =
    await AnalyticsConnectionService.getProjectAnalytics("project_1");

  expect(analytics?.provider).toBe(active);
});
