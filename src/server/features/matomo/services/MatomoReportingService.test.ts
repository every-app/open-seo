import { beforeEach, describe, expect, it, vi } from "vitest";
import { MatomoReportingService } from "@/server/features/matomo/services/MatomoReportingService";
import { createMatomoClient } from "@/server/lib/matomoClient";
import { AnalyticsErrorCode } from "@/server/lib/analyticsErrors";

const HOST = "https://matomo.example.com";
const mocks = vi.hoisted(() => ({
  getByProjectId: vi.fn(),
  fetch: vi.fn<(url: string, init: RequestInit) => Promise<Response>>(),
  env: vi.fn<(name: string) => Promise<string | undefined>>(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: mocks.env,
}));
vi.mock(
  "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository",
  () => ({
    AnalyticsKeyConnectionRepository: { getByProjectId: mocks.getByProjectId },
  }),
);
vi.mock("@/server/features/matomo/services/MatomoService", () => ({
  MatomoService: {
    clientFor: () =>
      Promise.resolve(createMatomoClient({ host: HOST, tokenAuth: "token" })),
  },
}));

/** Answers each Matomo call by its API method, and records the bodies. */
function answer(byMethod: Record<string, unknown>) {
  mocks.fetch.mockImplementation((_url, init) => {
    const body = new URLSearchParams(
      typeof init.body === "string" ? init.body : "",
    );
    const key = `${body.get("method")}:${body.get("period") ?? ""}`;
    const value = byMethod[key] ?? byMethod[body.get("method") ?? ""] ?? [];
    return Promise.resolve(Response.json(value));
  });
}

function bodies() {
  return mocks.fetch.mock.calls.map(
    ([, init]) =>
      new URLSearchParams(typeof init.body === "string" ? init.body : ""),
  );
}

const range = {
  projectId: "project_1",
  startDate: "2026-11-01",
  endDate: "2026-11-07",
};

describe("MatomoReportingService", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mocks.fetch);
    // The instance is the operator's trusted MATOMO_HOST, so plain fetch reaches it.
    mocks.env.mockImplementation((name) =>
      Promise.resolve(name === "MATOMO_HOST" ? HOST : undefined),
    );
    mocks.getByProjectId.mockResolvedValue({
      siteId: "1",
      siteName: "Example",
      host: HOST,
      timeZone: "Europe/Bucharest",
    });
  });

  it("reads organic totals from the Search Engines channel and a daily trend", async () => {
    answer({
      "Referrers.getReferrerType:range": [
        { label: "Direct Entry", nb_visits: 50 },
        {
          label: "Search Engines",
          segment: "referrerType==search",
          nb_visits: 20,
          nb_actions: 40,
          bounce_count: 5,
          sum_visit_length: 600,
        },
      ],
      "Referrers.getReferrerType:day": {
        "2026-11-02": [{ label: "Search Engines", nb_visits: 3 }],
        "2026-11-01": [{ label: "Direct Entry", nb_visits: 9 }],
      },
    });

    const result = await MatomoReportingService.getOrganicOverview(range);

    expect(result.current).toMatchObject({
      visits: 20,
      actions: 40,
      bounceRate: 0.25,
      avgVisitDuration: 30,
    });
    expect(result.trend).toEqual([
      { date: "2026-11-01", visits: 0, actions: 0 },
      { date: "2026-11-02", visits: 3, actions: 0 },
    ]);
    const [current, previous] = bodies().filter(
      (body) => body.get("period") === "range",
    );
    expect(current?.get("date")).toBe("2026-11-01,2026-11-07");
    expect(previous?.get("date")).toBe("2026-10-25,2026-10-31");
    expect(current?.get("token_auth")).toBe("token");
  });

  it("reads organic entry pages through the search segment, largest first, and pages them", async () => {
    answer({
      "SitesManager.getSiteFromId": {
        idsite: 1,
        name: "Example",
        main_url: "https://example.com",
      },
      "Actions.getEntryPageUrls": [
        { label: "/b", url: "https://example.com/b", entry_nb_visits: 4 },
        {
          label: "/a",
          url: "https://example.com/a",
          entry_nb_visits: 8,
          entry_bounce_count: 2,
        },
        { label: "c", entry_nb_visits: 1 },
      ],
    });

    const result = await MatomoReportingService.getOrganicLandingPages({
      ...range,
      limit: 2,
      offset: 0,
    });

    expect(result.rows).toMatchObject([
      {
        hostName: "example.com",
        landingPage: "/a",
        visits: 8,
        bounceRate: 0.25,
      },
      { hostName: "example.com", landingPage: "/b", visits: 4 },
    ]);
    expect(result.totalRowCount).toBe(3);
    const entries = bodies().find(
      (body) => body.get("method") === "Actions.getEntryPageUrls",
    );
    expect(entries?.get("segment")).toBe("referrerType==search");
  });

  it("says why organic pages are empty when Matomo doesn't archive the search segment", async () => {
    answer({
      "SitesManager.getSiteFromId": { idsite: 1, name: "Example" },
      "SegmentEditor.getAll": [
        { definition: "referrerType==search", auto_archive: "0" },
      ],
    });

    const result = await MatomoReportingService.getOrganicLandingPages(range);

    expect(result.rows).toEqual([]);
    expect(result.warnings).toContain("search_segment_not_archived");
  });

  it("maps Matomo's in-body token error to a rejected key", async () => {
    answer({
      "Referrers.getReferrerType": {
        result: "error",
        message: "Unable to authenticate with the provided token.",
      },
    });

    await expect(
      MatomoReportingService.getTrafficAcquisition(range),
    ).rejects.toMatchObject({ code: AnalyticsErrorCode.KeyRejected });
  });
});
