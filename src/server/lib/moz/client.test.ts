import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTUMN_SEO_DATA_BALANCE_FEATURE_ID,
  creditsForProviderUsd,
} from "@/shared/billing";

interface CheckCallArg {
  customerId: string;
  featureId: string;
  requiredBalance?: number;
  properties?: Record<string, unknown>;
  lock?: { lockId: string };
}

interface CheckResult {
  allowed: boolean;
  balance: { remaining: number } | null;
}

interface FinalizeCallArg {
  lockId: string;
  action: "confirm" | "release";
  overrideValue?: number;
}

const { checkMock, finalizeMock, getOrCreateMock, isHostedServerAuthModeMock } =
  vi.hoisted(() => ({
    checkMock: vi.fn<(arg: CheckCallArg) => Promise<CheckResult>>(),
    finalizeMock:
      vi.fn<(arg: FinalizeCallArg) => Promise<{ success: boolean }>>(),
    getOrCreateMock: vi.fn(),
    isHostedServerAuthModeMock: vi.fn(),
  }));

vi.mock("cloudflare:workers", () => ({
  env: {},
  waitUntil: vi.fn(),
}));

vi.mock("@/server/billing/autumn", () => ({
  autumn: {
    check: checkMock,
    balances: { finalize: finalizeMock },
  },
  AUTUMN_TRACK_RETRY_OPTIONS: {},
}));

// Keep the real subscription module (reserve/settle run against the mocked
// autumn facade) and only stub the customer lookup, so the Moz hold goes
// through the same seam DataForSEO's does.
vi.mock("@/server/billing/subscription", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrCreateOrganizationCustomer: getOrCreateMock,
  };
});

vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: isHostedServerAuthModeMock,
  getOptionalEnvValue: async () => "token",
}));

vi.mock("@/server/lib/posthog", () => ({
  captureServerEvent: vi.fn(),
}));

vi.mock("@/server/email/onboarding-drip", () => ({
  sendCreditsExhaustedEvent: vi.fn(),
}));

import { createMozClient } from "@/server/lib/moz/client";
import { MOZ_USD_PER_ROW } from "@/shared/dataProviders";
const fetchMock = vi.fn<typeof fetch>();

afterEach(() => vi.unstubAllGlobals());

const billingCustomer = {
  organizationId: "org_123",
  userId: "user_123",
  userEmail: "alice@example.com",
};

const siteQuery = { query: "example.com", scope: "domain" } as const;

const linksInput = {
  siteQuery,
  limit: 50,
  sort: "source_page_authority",
  filters: ["external"],
  scope: "domain",
} as const;

// Moz charges the rows a list returned, so five links settle well below the
// 50-row estimate that was held.
const RETURNED_LINKS = 5;
const ESTIMATED_CREDITS = creditsForProviderUsd(MOZ_USD_PER_ROW * 50);
const BILLED_CREDITS = creditsForProviderUsd(MOZ_USD_PER_ROW * RETURNED_LINKS);

// The smallest shapes the fetcher types accept; the client passes them through.
const site = {
  page: "example.com/",
  subdomain: "example.com",
  root_domain: "example.com",
};
const links = Array.from({ length: RETURNED_LINKS }, () => ({
  source_site_metrics: site,
  target_site_metrics: site,
}));

beforeEach(() => {
  isHostedServerAuthModeMock.mockResolvedValue(true);
  getOrCreateMock.mockResolvedValue({ id: "org_123" });
  checkMock.mockResolvedValue({ allowed: true, balance: { remaining: 5000 } });
  finalizeMock.mockResolvedValue({ success: true });
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () =>
    Response.json({ result: { links, offset: {} } }),
  );
});

describe("createMozClient", () => {
  it("holds the row estimate under a moz lock, then confirms the rows returned", async () => {
    const result = await createMozClient(billingCustomer).links(linksInput);

    expect(result.links).toHaveLength(RETURNED_LINKS);
    expect(checkMock).toHaveBeenCalledTimes(1);
    const [holdCall] = checkMock.mock.calls[0];
    expect(holdCall).toMatchObject({
      customerId: "org_123",
      featureId: AUTUMN_SEO_DATA_BALANCE_FEATURE_ID,
      requiredBalance: ESTIMATED_CREDITS,
      properties: { creditFeature: "backlinks" },
    });
    expect(finalizeMock).toHaveBeenCalledTimes(1);
    expect(finalizeMock.mock.calls[0][0]).toMatchObject({
      lockId: holdCall.lock?.lockId,
      action: "confirm",
      overrideValue: BILLED_CREDITS,
    });
  });

  it("reports a refused history separately and charges only the current metrics", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ result: { site_metrics: site } }))
      .mockResolvedValueOnce(
        Response.json({ error: { code: -32670 } }, { status: 403 }),
      );
    const result = await createMozClient(billingCustomer).siteOverview({
      siteQuery,
      valuesFor: ["external_pages_to_root_domain"],
      deltasFor: [],
    });
    expect(result).toMatchObject({
      metrics: site,
      histories: null,
      historyErrorCode: "MOZ_QUOTA_EXHAUSTED",
    });
    expect(finalizeMock.mock.calls[0][0]).toMatchObject({
      action: "confirm",
      overrideValue: creditsForProviderUsd(MOZ_USD_PER_ROW),
    });
  });

  it("charges only returned rows when a malformed link invalidates the page", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        result: { links: [links[0], {}], offset: {} },
      }),
    );
    await expect(
      createMozClient(billingCustomer).links(linksInput),
    ).rejects.toMatchObject({ code: "INTERNAL_ERROR" });
    expect(finalizeMock.mock.calls[0][0]).toMatchObject({
      action: "confirm",
      overrideValue: creditsForProviderUsd(MOZ_USD_PER_ROW * 2),
    });
  });

  it("releases the hold and rethrows when Moz refuses the call", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: { code: -32670 } }, { status: 403 }),
    );

    await expect(
      createMozClient(billingCustomer).links(linksInput),
    ).rejects.toMatchObject({ code: "MOZ_QUOTA_EXHAUSTED" });

    expect(finalizeMock).toHaveBeenCalledTimes(1);
    expect(finalizeMock.mock.calls[0][0]).toMatchObject({ action: "release" });
  });

  it("holds and settles the overview's two calls once", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ result: { site_metrics: site } }))
      .mockResolvedValueOnce(
        Response.json({
          result: {
            site_metrics_histories: {
              monthly_history_values: [
                {
                  metric_name: "external_pages_to_root_domain",
                  metric_values: [],
                },
              ],
              monthly_history_deltas: [
                {
                  metric_name: "external_pages_to_root_domain",
                  metric_deltas: {},
                },
              ],
            },
          },
        }),
      );

    await createMozClient(billingCustomer).siteOverview({
      siteQuery,
      valuesFor: ["external_pages_to_root_domain"],
      deltasFor: ["external_pages_to_root_domain"],
    });

    expect(checkMock).toHaveBeenCalledTimes(1);
    expect(finalizeMock).toHaveBeenCalledTimes(1);
    expect(finalizeMock.mock.calls[0][0]).toMatchObject({
      action: "confirm",
      overrideValue:
        creditsForProviderUsd(MOZ_USD_PER_ROW) +
        creditsForProviderUsd(MOZ_USD_PER_ROW * 2),
    });
  });
});
