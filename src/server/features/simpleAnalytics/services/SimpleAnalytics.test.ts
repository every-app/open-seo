import {
  beginApproval,
  redeemApproval,
} from "@/server/lib/simpleAnalyticsApproval";
import { symmetricDecrypt } from "better-auth/crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SimpleAnalyticsService } from "./SimpleAnalyticsService";
import { SimpleAnalyticsReportingService as reports } from "./SimpleAnalyticsReportingService";
import { AnalyticsErrorCode } from "@/server/lib/analyticsErrors";
import { AnalyticsProvider, AnalyticsSetupProblem } from "@/shared/analytics";

const secret = "test-secret-that-is-at-least-32-chars";
const mocks = vi.hoisted(() => ({
  upsert: vi.fn<(row: { encryptedApiKey: string }) => Promise<void>>(),
  setActiveProvider: vi.fn(),
  getByProjectId: vi.fn(),
}));
vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async () => secret,
}));
vi.mock(
  "@/server/features/analytics/repositories/AnalyticsKeyConnectionRepository",
  () => ({ AnalyticsKeyConnectionRepository: mocks }),
);
vi.mock(
  "@/server/features/analytics/services/AnalyticsConnectionService",
  () => ({ AnalyticsConnectionService: mocks }),
);
const input = {
  projectId: "project_1",
  organizationId: "org_1",
  userId: "user_1",
  siteDomain: "example.com",
  apiKey: "sa_api_key_example1234",
};
const page = {
  projectId: input.projectId,
  startDate: "2026-03-01",
  endDate: "2026-03-02",
};
const request = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
beforeEach(() => {
  vi.stubGlobal("fetch", request);
  request.mockImplementation(async () =>
    Response.json({ ok: true, timezone: "Europe/Rome", pages: [] }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});
async function connect() {
  await SimpleAnalyticsService.connect(input);
  const row = mocks.upsert.mock.calls[0][0];
  mocks.getByProjectId.mockResolvedValue(row);
  return row;
}
it("checks page access with an API key header and saves the website's time zone and encrypted key", async () => {
  const row = await connect();
  const [url, init] = request.mock.calls[0];
  expect(url).toMatch(/^https:\/\/simpleanalytics.com\/example.com\.json\?/);
  expect(url).not.toContain(input.apiKey);
  expect(init?.redirect).toBe("manual");
  expect(new Headers(init?.headers).get("Api-Key")).toBe(input.apiKey);
  expect(row).toMatchObject({
    provider: AnalyticsProvider.SimpleAnalytics,
    siteId: input.siteDomain,
    timeZone: "Europe/Rome",
    apiKeyHint: "1234",
  });
  await expect(
    symmetricDecrypt({ key: secret, data: row.encryptedApiKey }),
  ).resolves.toBe(input.apiKey);
  expect(mocks.setActiveProvider).toHaveBeenCalledWith(
    input.projectId,
    AnalyticsProvider.SimpleAnalytics,
  );
});
it("keeps the previous connection when the key cannot read pages", async () => {
  request.mockResolvedValueOnce(new Response(null, { status: 403 }));
  await expect(SimpleAnalyticsService.connect(input)).resolves.toEqual({
    ok: false,
    problem: AnalyticsSetupProblem.KeyRejected,
  });
  expect(mocks.upsert).not.toHaveBeenCalled();
  expect(mocks.setActiveProvider).not.toHaveBeenCalled();
});
it("merges search referrals before sorting and paging", async () => {
  await connect();
  request.mockImplementation(async (url) => {
    const params = new URL(url).searchParams;
    expect(params.get("timezone")).toBe("Europe/Rome");
    const pages =
      params.get("referrer") === "google"
        ? [
            { value: "/a", visitors: 5, pageviews: 5 },
            { value: "/b", visitors: 4, pageviews: 4 },
          ]
        : [{ value: "/b", visitors: 1, pageviews: 1 }];
    return Response.json({ ok: true, pages });
  });
  const result = await reports.getOrganicLandingPages({ ...page, limit: 1 });
  expect(result.rows).toEqual([
    { hostName: "example.com", landingPage: "/b", visits: 6, pageviews: 6 },
  ]);
  expect(result.pageInfo.nextOffset).toBe(1);
});
it("separates the comparison period and groups weeks from Monday", async () => {
  await connect();
  request.mockImplementation(async () =>
    Response.json({
      ok: true,
      histogram: [
        { date: "2026-02-28", visitors: 1, pageviews: 1 },
        { date: "2026-03-01", visitors: 2, pageviews: 2 },
        { date: "2026-03-02", visitors: 3, pageviews: 3 },
      ],
    }),
  );
  const result = await reports.getOrganicOverview({ ...page, trend: "weekly" });
  expect(result.comparison.visits).toMatchObject({ current: 15, previous: 3 });
  expect(result.trend).toMatchObject([
    { weekStart: "2026-02-23", visits: 6 },
    { weekStart: "2026-03-02", visits: 9 },
  ]);
});
it("counts all events once when no search filter is requested", async () => {
  await connect();
  request.mockImplementation(async (url) => {
    const params = new URL(url).searchParams;
    expect(params.get("events")).toBe("*");
    expect(params.has("referrer")).toBe(false);
    return Response.json({ ok: true, events: [{ name: "signup", total: 9 }] });
  });
  expect(
    (await reports.getConversions({ ...page, channel: "all" })).rows,
  ).toEqual([{ event: "signup", events: 9 }]);
});
it("preserves the provider's retry interval", async () => {
  await connect();
  request.mockResolvedValueOnce(
    new Response(null, { status: 429, headers: { "retry-after": "42" } }),
  );
  await expect(reports.getTrafficAcquisition(page)).rejects.toMatchObject({
    code: AnalyticsErrorCode.RateLimited,
    retryAfterSeconds: 42,
  });
});

it("binds the private device code to the requesting user, project and site", async () => {
  const binding = {
    userId: input.userId,
    projectId: input.projectId,
    siteDomain: input.siteDomain,
  };
  request.mockResolvedValueOnce(
    Response.json({
      device_code: "private-device-code",
      user_code: "ABCD-EFGH",
      expires_in: 600,
      interval: 5,
    }),
  );
  const approval = await beginApproval(binding);
  expect(JSON.stringify(approval)).not.toContain("private-device-code");
  for (const changed of [
    { userId: "another" },
    { projectId: "another" },
    { siteDomain: "different.org" },
  ]) {
    await expect(
      redeemApproval({ ...binding, ...changed }, approval.ticket),
    ).rejects.toThrow("Start a new");
  }
  expect(request).toHaveBeenCalledTimes(1);
  request.mockResolvedValueOnce(
    Response.json({ error: "authorization_pending" }, { status: 400 }),
  );
  await expect(redeemApproval(binding, approval.ticket)).resolves.toBeNull();
  request.mockResolvedValueOnce(Response.json({ access_token: "approved" }));
  await expect(redeemApproval(binding, approval.ticket)).resolves.toBe(
    "approved",
  );
});
it("reads approved reports with a bearer token and excludes identified ads", async () => {
  const site = { hostname: input.siteDomain, timezone: "Europe/Rome" };
  request.mockResolvedValueOnce(
    Response.json({ ...site, lists: { pages: [] } }),
  );
  await SimpleAnalyticsService.connect({
    ...input,
    apiKey: "approved",
    tools: true,
  });
  mocks.getByProjectId.mockResolvedValue(mocks.upsert.mock.calls[0][0]);
  request.mockResolvedValueOnce(
    Response.json({
      ...site,
      histogram: [{ date: page.startDate, visitors: 4, pageviews: 6 }],
    }),
  );
  const result = await reports.getOrganicOverview(page);
  expect(result.current).toEqual({ visits: 4, pageviews: 6 });
  const [url, init] = request.mock.calls[1];
  expect(url).toBe(
    "https://dashboard.simpleanalytics.com/api/v1/tools/get_histogram",
  );
  expect(new Headers(init?.headers).get("Authorization")).toBe(
    "Bearer approved",
  );
  expect(init?.body).toContain("google:organic");
  request.mockResolvedValueOnce(
    Response.json({ ...site, events: [{ name: "signup", count: 2 }] }),
  );
  expect((await reports.getConversions(page)).rows).toEqual([
    { event: "signup", events: 2 },
  ]);
});
