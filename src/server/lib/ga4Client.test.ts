import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeGa4Response } from "@/server/features/ga4/services/Ga4ReportNormalization";
import { createGa4AdminClient, createGa4DataClient } from "./ga4Client";
import {
  Ga4AdminApiError,
  Ga4DataApiError,
  Ga4MalformedResponseError,
  Ga4TokenError,
} from "./ga4Errors";

const mocks = vi.hoisted(() => ({
  getAccessToken: vi.fn(),
  fetch: vi.fn<typeof fetch>(),
}));

vi.mock("@/server/features/google/googleOAuth", () => ({
  getGoogleAccessToken: mocks.getAccessToken,
}));

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status });
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}

describe("ga4Client admin API", () => {
  beforeEach(() => {
    mocks.getAccessToken.mockResolvedValue("ga4_tok");
    vi.stubGlobal("fetch", mocks.fetch);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("uses the dedicated Analytics grant and paginates property discovery", async () => {
    mocks.fetch
      .mockResolvedValueOnce(
        jsonResponse({
          accountSummaries: [
            {
              account: "accounts/1",
              displayName: "Agency",
              propertySummaries: [
                { property: "properties/11", displayName: "Site A" },
              ],
            },
          ],
          nextPageToken: "page-2",
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          accountSummaries: [
            {
              account: "accounts/2",
              displayName: "Client",
              propertySummaries: [
                { property: "properties/22", displayName: "Site B" },
              ],
            },
          ],
        }),
      );

    await expect(
      createGa4AdminClient({
        userId: "u1",
        ga4AccountId: "google-sub-a",
      }).listProperties(),
    ).resolves.toEqual([
      {
        propertyId: "properties/11",
        displayName: "Site A",
        accountDisplayName: "Agency",
      },
      {
        propertyId: "properties/22",
        displayName: "Site B",
        accountDisplayName: "Client",
      },
    ]);
    expect(mocks.getAccessToken).toHaveBeenCalledWith({
      providerId: "google-analytics",
      userId: "u1",
      accountId: "google-sub-a",
    });
    expect(requestUrl(mocks.fetch.mock.calls[1][0])).toContain(
      "pageToken=page-2",
    );
    expect(mocks.getAccessToken).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      label: "a rejected grant",
      respond: () =>
        mocks.fetch.mockResolvedValue(jsonResponse({ error: "expired" }, 401)),
      status: 401,
    },
    {
      label: "a transport failure",
      respond: () =>
        mocks.fetch.mockRejectedValue(new TypeError("connection reset")),
      status: 0,
    },
  ])(
    "classifies $label as a typed admin error with status $status",
    async ({ respond, status }) => {
      respond();
      const client = createGa4AdminClient({
        userId: "u1",
        ga4AccountId: "google-sub-a",
      });
      await expect(client.listProperties()).rejects.toBeInstanceOf(
        Ga4AdminApiError,
      );
      await expect(client.listProperties()).rejects.toMatchObject({ status });
    },
  );

  it("reads measurement settings when Google omits fields at their default value", async () => {
    mocks.fetch
      .mockResolvedValueOnce(
        jsonResponse({
          dataStreams: [
            { name: "properties/11/dataStreams/22", type: "WEB_DATA_STREAM" },
          ],
        }),
      )
      .mockResolvedValueOnce(jsonResponse({}))
      .mockResolvedValueOnce(
        jsonResponse({
          keyEvents: [
            { eventName: "purchase", defaultValue: { currencyCode: "USD" } },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          customDimensions: [{ parameterName: "plan", scope: "EVENT" }],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ customMetrics: [{ parameterName: "credits" }] }),
      );
    const client = createGa4AdminClient({
      userId: "u1",
      ga4AccountId: "google-sub-a",
    });

    await expect(client.listDataStreams("properties/11")).resolves.toEqual([
      {
        name: "properties/11/dataStreams/22",
        type: "WEB_DATA_STREAM",
        displayName: "",
      },
    ]);
    await expect(
      client.getEnhancedMeasurementSettings("properties/11/dataStreams/22"),
    ).resolves.toMatchObject({
      streamEnabled: false,
      siteSearchEnabled: false,
    });
    await expect(client.listKeyEvents("properties/11")).resolves.toEqual([
      {
        eventName: "purchase",
        countingMethod: "COUNTING_METHOD_UNSPECIFIED",
        defaultValue: { numericValue: 0, currencyCode: "USD" },
      },
    ]);
    await expect(
      client.listCustomDimensions("properties/11"),
    ).resolves.toMatchObject([
      { displayName: "", scope: "EVENT", disallowAdsPersonalization: false },
    ]);
    await expect(client.listCustomMetrics("properties/11")).resolves.toEqual([
      {
        parameterName: "credits",
        displayName: "",
        description: "",
        measurementUnit: "MEASUREMENT_UNIT_UNSPECIFIED",
        scope: "METRIC_SCOPE_UNSPECIFIED",
        restrictedMetricType: [],
      },
    ]);
  });

  it("logs which field of a mismatched response failed, without its value", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.fetch.mockResolvedValueOnce(
      jsonResponse({
        keyEvents: [{ eventName: "purchase", custom: "secret" }],
      }),
    );

    await expect(
      createGa4AdminClient({
        userId: "u1",
        ga4AccountId: "google-sub-a",
      }).listKeyEvents("properties/11"),
    ).rejects.toBeInstanceOf(Ga4MalformedResponseError);

    expect(warn).toHaveBeenCalledWith(
      "ga4.admin-malformed-response",
      expect.objectContaining({
        resource: "keyEvents",
        issues: [expect.objectContaining({ path: "keyEvents.0.custom" })],
      }),
    );
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/secret|purchase/);
  });

  it("throws a token error when no access token can be minted", async () => {
    mocks.getAccessToken.mockRejectedValue(new Error("revoked"));
    await expect(
      createGa4AdminClient({
        userId: "u1",
        ga4AccountId: "google-sub-a",
      }).listProperties(),
    ).rejects.toBeInstanceOf(Ga4TokenError);
  });

  it("reports a token endpoint timeout as an outage, not a revoked grant", async () => {
    mocks.getAccessToken.mockRejectedValue(
      new DOMException("timed out", "TimeoutError"),
    );
    await expect(
      createGa4AdminClient({
        userId: "u1",
        ga4AccountId: "google-sub-a",
      }).listProperties(),
    ).rejects.toBeInstanceOf(Ga4AdminApiError);
  });
});

const dataClientConfig = {
  userId: "user_1",
  ga4AccountId: "account_1",
  propertyId: "properties/123",
};

const reportRequest = {
  dateRanges: [{ startDate: "2026-07-01", endDate: "2026-07-28" }],
  dimensions: [{ name: "hostName" }],
  metrics: [{ name: "sessions" }],
  offset: "0",
  limit: "100",
  orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
  keepEmptyRows: false as const,
  returnPropertyQuota: true as const,
};

const reportResponse = {
  dimensionHeaders: [{ name: "hostName" }],
  metricHeaders: [{ name: "sessions", type: "TYPE_INTEGER" }],
  rows: [
    {
      dimensionValues: [{ value: "example.com" }],
      metricValues: [{ value: "12" }],
    },
  ],
  rowCount: 1,
};

describe("ga4Client data API", () => {
  beforeEach(() => {
    mocks.getAccessToken.mockResolvedValue("token");
    vi.stubGlobal("fetch", mocks.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("posts a fixed report to the selected property with its dedicated grant", async () => {
    mocks.fetch.mockResolvedValue(jsonResponse(reportResponse));
    const result =
      await createGa4DataClient(dataClientConfig).runReport(reportRequest);

    expect(result.rowCount).toBe(1);
    expect(mocks.getAccessToken).toHaveBeenCalledWith({
      providerId: "google-analytics",
      userId: "user_1",
      accountId: "account_1",
    });
    expect(mocks.fetch).toHaveBeenCalledWith(
      "https://analyticsdata.googleapis.com/v1beta/properties/123:runReport",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify(reportRequest),
      }),
    );
  });

  it("flags a report missing dates and preserves Google's explanation", async () => {
    const dataTruncationReasons = [
      {
        dataTruncationType: "DATA_TRUNCATION_TYPE_PROPERTY",
        dataTruncationMessage:
          "Earlier events fell outside the retention period.",
        dataTruncationDate: "2026-07-08",
        dataTruncationDateRanges: [
          { startDate: "2026-07-01", endDate: "2026-07-07" },
        ],
      },
      { dataTruncationType: "DATA_TRUNCATION_TYPE_DATE_RANGE" },
    ];
    mocks.fetch.mockResolvedValueOnce(
      jsonResponse({ ...reportResponse, metadata: { dataTruncationReasons } }),
    );
    const response =
      await createGa4DataClient(dataClientConfig).runReport(reportRequest);

    const report = normalizeGa4Response(response, reportRequest);
    expect(report.rows[0]?.sessions).toBe(12);
    expect(report.reportMetadata).toMatchObject({
      hasLimitedData: true,
      dataTruncationReasons,
    });
  });

  it("reuses one token promise for concurrent reports on the same client", async () => {
    mocks.fetch.mockImplementation(async () =>
      Response.json({
        dimensionHeaders: [{ name: "hostName" }],
        metricHeaders: [{ name: "sessions", type: "TYPE_INTEGER" }],
        rowCount: 0,
      }),
    );
    const client = createGa4DataClient(dataClientConfig);

    await Promise.all([
      client.runReport(reportRequest),
      client.runReport(reportRequest),
    ]);

    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.getAccessToken).toHaveBeenCalledTimes(1);
  });

  it("returns a report Google accepts after refusing it with a 429", async () => {
    vi.useFakeTimers();
    mocks.fetch
      .mockResolvedValueOnce(new Response("{}", { status: 429 }))
      .mockResolvedValueOnce(Response.json({ rowCount: 0 }));
    const promise =
      createGa4DataClient(dataClientConfig).runReport(reportRequest);

    await vi.runAllTimersAsync();

    await expect(promise).resolves.toMatchObject({ rowCount: 0 });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });

  it("gives up on a report Google keeps refusing, keeping a safe retry delay", async () => {
    vi.useFakeTimers();
    mocks.fetch.mockImplementation(
      async () =>
        new Response('{"error":{"message":"private upstream detail"}}', {
          status: 429,
          headers: { "retry-after": "120" },
        }),
    );
    const promise =
      createGa4DataClient(dataClientConfig).runReport(reportRequest);
    const rejection = expect(promise).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: 120,
    });

    await vi.runAllTimersAsync();

    await rejection;
    await expect(promise).rejects.toBeInstanceOf(Ga4DataApiError);
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
  });

  it("retains only safe Google error categories from a rejected request", async () => {
    mocks.fetch.mockResolvedValue(
      Response.json(
        {
          error: {
            message: "contains project-specific private detail",
            status: "PERMISSION_DENIED",
            details: [
              {
                reason: "SERVICE_DISABLED",
                metadata: { service: "analyticsdata.googleapis.com" },
              },
            ],
          },
        },
        { status: 403 },
      ),
    );
    await expect(
      createGa4DataClient(dataClientConfig).runReport(reportRequest),
    ).rejects.toMatchObject({
      status: 403,
      upstreamReason: "SERVICE_DISABLED",
    });
  });

  it("rejects malformed successful responses", async () => {
    mocks.fetch.mockResolvedValue(Response.json({ rows: "not-an-array" }));
    await expect(
      createGa4DataClient(dataClientConfig).runReport(reportRequest),
    ).rejects.toBeInstanceOf(Ga4MalformedResponseError);
  });

  it("rejects a non-canonical property identifier before fetching", async () => {
    expect(() =>
      createGa4DataClient({
        ...dataClientConfig,
        propertyId: "123",
      }),
    ).toThrow();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("converts transport failures to a typed upstream error", async () => {
    mocks.fetch.mockRejectedValue(new TypeError("DNS failure"));
    await expect(
      createGa4DataClient(dataClientConfig).runReport(reportRequest),
    ).rejects.toMatchObject({ status: 0 });
  });
});
