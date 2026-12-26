/* eslint-disable max-lines -- one client module per Google integration (gscClient precedent); GA4 spans the Admin and Data APIs */
import { z } from "zod";
import { getGoogleAccessToken } from "@/server/features/google/googleOAuth";
import { getGoogleAccessMode } from "@/server/features/google/googleAccess";
import { getGatewayGoogleFetch } from "@/server/features/google/gatewayGoogle";
import {
  Ga4AdminApiError,
  Ga4DataApiError,
  Ga4MalformedResponseError,
  Ga4TokenError,
} from "@/server/lib/ga4Errors";
import { GA4_OAUTH_PROVIDER_ID } from "@/shared/ga4";

const GA4_ADMIN_API_BASE = "https://analyticsadmin.googleapis.com/v1beta";
const GA4_ADMIN_ALPHA_API_BASE =
  "https://analyticsadmin.googleapis.com/v1alpha";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const GA4_DATA_API_BASE = "https://analyticsdata.googleapis.com/v1beta";
const MAX_ACCOUNT_SUMMARY_PAGES = 100;
const MAX_ERROR_BODY_LENGTH = 8_000;
// runReport answers in ~0.5 s (p99 2.5 s); past this Google is stuck, and the
// call would hold one of the Worker's 6 outbound connections.
const GA4_TIMEOUT_MS = 45_000;
// Google refuses some reports with a 429 in the first minutes after :00 and
// :30, when scheduled agent runs start, and the same property usually accepts
// another report within 3 s. Retrying twice clears most of those refusals.
const MAX_RATE_LIMIT_RETRIES = 2;
const propertyIdSchema = z.string().regex(/^properties\/\d+$/);
const dataStreamNameSchema = z
  .string()
  .regex(/^properties\/\d+\/dataStreams\/\d+$/);

const propertySummarySchema = z.object({
  property: propertyIdSchema,
  displayName: z.string(),
});

const accountSummarySchema = z.object({
  account: z.string().regex(/^accounts\/\d+$/),
  displayName: z.string(),
  propertySummaries: z.array(propertySummarySchema).optional(),
});

const accountSummariesResponseSchema = z.object({
  accountSummaries: z.array(accountSummarySchema).optional(),
  nextPageToken: z.string().optional(),
});

const propertySchema = z.object({
  name: propertyIdSchema,
  displayName: z.string(),
  timeZone: z.string().min(1),
  currencyCode: z.string().min(1),
});

// ProtoJSON omits a scalar field at its default value (false, "", 0, or an
// enum's *_UNSPECIFIED), even one the reference marks Required. Each Admin
// API schema below fills that default in, so an unset field reads as unset.
const dataStreamSchema = z.object({
  name: dataStreamNameSchema,
  type: z.string().default("DATA_STREAM_TYPE_UNSPECIFIED"),
  displayName: z.string().default(""),
  createTime: z.string().optional(),
  updateTime: z.string().optional(),
  webStreamData: z
    .object({
      measurementId: z.string().optional(),
      defaultUri: z.string().optional(),
    })
    .optional(),
  androidAppStreamData: z
    .object({ packageName: z.string().optional() })
    .optional(),
  iosAppStreamData: z.object({ bundleId: z.string().optional() }).optional(),
});
const dataStreamsResponseSchema = z.object({
  dataStreams: z.array(dataStreamSchema).optional(),
  nextPageToken: z.string().optional(),
});
const enhancedMeasurementSettingsSchema = z.object({
  streamEnabled: z.boolean().default(false),
  scrollsEnabled: z.boolean().default(false),
  outboundClicksEnabled: z.boolean().default(false),
  siteSearchEnabled: z.boolean().default(false),
  videoEngagementEnabled: z.boolean().default(false),
  fileDownloadsEnabled: z.boolean().default(false),
  pageChangesEnabled: z.boolean().default(false),
  formInteractionsEnabled: z.boolean().default(false),
  searchQueryParameter: z.string().default(""),
  uriQueryParameter: z.string().optional().default(""),
});
const keyEventSchema = z.object({
  eventName: z.string(),
  createTime: z.string().optional(),
  deletable: z.boolean().optional(),
  custom: z.boolean().optional(),
  countingMethod: z.string().default("COUNTING_METHOD_UNSPECIFIED"),
  defaultValue: z
    .object({
      numericValue: z.number().default(0),
      currencyCode: z.string().default(""),
    })
    .optional(),
});
const keyEventsResponseSchema = z.object({
  keyEvents: z.array(keyEventSchema).optional(),
  nextPageToken: z.string().optional(),
});
const customDimensionSchema = z.object({
  parameterName: z.string(),
  displayName: z.string().default(""),
  description: z.string().optional().default(""),
  scope: z.string().default("DIMENSION_SCOPE_UNSPECIFIED"),
  disallowAdsPersonalization: z.boolean().optional().default(false),
});
const customDimensionsResponseSchema = z.object({
  customDimensions: z.array(customDimensionSchema).optional(),
  nextPageToken: z.string().optional(),
});
const customMetricSchema = z.object({
  parameterName: z.string(),
  displayName: z.string().default(""),
  description: z.string().optional().default(""),
  measurementUnit: z.string().default("MEASUREMENT_UNIT_UNSPECIFIED"),
  scope: z.string().default("METRIC_SCOPE_UNSPECIFIED"),
  restrictedMetricType: z.array(z.string()).optional().default([]),
});
const customMetricsResponseSchema = z.object({
  customMetrics: z.array(customMetricSchema).optional(),
  nextPageToken: z.string().optional(),
});

type Ga4PropertySummary = {
  propertyId: string;
  displayName: string;
  accountDisplayName: string;
};

type Ga4Property = z.infer<typeof propertySchema>;

async function getGa4AccessToken(opts: {
  userId: string;
  ga4AccountId: string;
}): Promise<string> {
  try {
    return await getGoogleAccessToken({
      providerId: GA4_OAUTH_PROVIDER_ID,
      userId: opts.userId,
      accountId: opts.ga4AccountId,
    });
  } catch (error) {
    // A slow token endpoint is an outage, not a revoked grant: don't ask the
    // user to reconnect.
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Ga4AdminApiError(
        0,
        "Google Analytics is temporarily unavailable.",
      );
    }
    throw new Ga4TokenError(
      "Could not mint a Google Analytics access token.",
      error,
    );
  }
}

function adminMessageForStatus(status: number): string {
  if (status === 401) return "Google Analytics connection expired.";
  if (status === 403) {
    return "Google Analytics denied access. Check the account's property access and enabled APIs.";
  }
  if (status === 429) return "Google Analytics rate limit reached.";
  return `Google Analytics Admin API error (${status}).`;
}

/**
 * Parses a measurement settings response. A mismatch logs which field failed
 * and why (Zod's messages name types, never the values Google sent).
 */
function parseAdminResponse<T>(
  schema: z.ZodType<T>,
  resource: string,
  data: unknown,
): T {
  const parsed = schema.safeParse(data);
  if (parsed.success) return parsed.data;
  console.warn("ga4.admin-malformed-response", {
    event: "ga4.admin-malformed-response",
    resource,
    issues: parsed.error.issues.slice(0, 10).map((issue) => ({
      path: issue.path.join("."),
      code: issue.code,
      message: issue.message,
    })),
  });
  throw new Ga4MalformedResponseError();
}

type Authenticated = { fetch: typeof fetch; headers: Record<string, string> };

/**
 * The fetch and headers that reach Google Analytics authenticated, resolved
 * once per client: behind the gateway, the gateway's fetch with the
 * member's token on it (gatewayGoogle.ts); otherwise OpenSEO's own grant.
 */
async function authenticateGa4(opts: {
  userId: string;
  ga4AccountId: string;
}): Promise<Authenticated> {
  if ((await getGoogleAccessMode()) === "gateway") {
    const gatewayFetch = await getGatewayGoogleFetch(opts.userId);
    if (!gatewayFetch) {
      throw new Ga4TokenError(
        "Google isn't reachable through the Every App gateway here.",
      );
    }
    return { fetch: gatewayFetch, headers: {} };
  }
  return {
    fetch,
    headers: { Authorization: `Bearer ${await getGa4AccessToken(opts)}` },
  };
}

function memoizedGa4Access(opts: { userId: string; ga4AccountId: string }) {
  let authenticated: Promise<Authenticated> | undefined;
  return () => (authenticated ??= authenticateGa4(opts));
}

/** Read-only Admin API client used only for account/property discovery. */
export function createGa4AdminClient(opts: {
  userId: string;
  ga4AccountId: string;
}) {
  const access = memoizedGa4Access(opts);

  async function request(url: string): Promise<unknown> {
    const { fetch: send, headers } = await access();
    let response: Response;
    try {
      response = await send(url, {
        headers,
        signal: AbortSignal.timeout(GA4_TIMEOUT_MS),
      });
    } catch {
      throw new Ga4AdminApiError(
        0,
        "Google Analytics Admin API is temporarily unavailable.",
      );
    }
    if (!response.ok) {
      throw new Ga4AdminApiError(
        response.status,
        adminMessageForStatus(response.status),
      );
    }
    return response.json();
  }

  // oxlint-disable-next-line unicorn/consistent-function-scoping -- existing nested helper
  function propertyUrl(base: string, propertyId: string, child: string): URL {
    const canonicalId = propertyIdSchema.parse(propertyId);
    return new URL(`${base}/${canonicalId}/${child}`);
  }

  return {
    async getUserInfoEmail(): Promise<string | null> {
      const data = z
        .object({ email: z.string().email().optional() })
        .parse(await request(GOOGLE_USERINFO_URL));
      return data.email ?? null;
    },

    async listProperties(): Promise<Ga4PropertySummary[]> {
      const properties: Ga4PropertySummary[] = [];
      let pageToken: string | undefined;

      for (let page = 0; page < MAX_ACCOUNT_SUMMARY_PAGES; page += 1) {
        const url = new URL(`${GA4_ADMIN_API_BASE}/accountSummaries`);
        url.searchParams.set("pageSize", "200");
        if (pageToken) url.searchParams.set("pageToken", pageToken);
        const response = accountSummariesResponseSchema.parse(
          await request(url.toString()),
        );
        for (const account of response.accountSummaries ?? []) {
          for (const property of account.propertySummaries ?? []) {
            properties.push({
              propertyId: property.property,
              displayName: property.displayName,
              accountDisplayName: account.displayName,
            });
          }
        }

        pageToken = response.nextPageToken || undefined;
        if (!pageToken) return properties;
      }

      throw new Error(
        "Google Analytics property discovery exceeded 100 pages.",
      );
    },

    async getProperty(propertyId: string): Promise<Ga4Property> {
      const canonicalId = propertyIdSchema.parse(propertyId);
      return propertySchema.parse(
        await request(`${GA4_ADMIN_API_BASE}/${canonicalId}`),
      );
    },

    async listDataStreams(propertyId: string) {
      const url = propertyUrl(
        GA4_ADMIN_ALPHA_API_BASE,
        propertyId,
        "dataStreams",
      );
      url.searchParams.set("pageSize", "200");
      const response = parseAdminResponse(
        dataStreamsResponseSchema,
        "dataStreams",
        await request(url.toString()),
      );
      return response.dataStreams ?? [];
    },

    async getEnhancedMeasurementSettings(streamName: string) {
      const canonicalName = dataStreamNameSchema.parse(streamName);
      return parseAdminResponse(
        enhancedMeasurementSettingsSchema,
        "enhancedMeasurementSettings",
        await request(
          `${GA4_ADMIN_ALPHA_API_BASE}/${canonicalName}/enhancedMeasurementSettings`,
        ),
      );
    },

    async listKeyEvents(propertyId: string) {
      const url = propertyUrl(GA4_ADMIN_API_BASE, propertyId, "keyEvents");
      url.searchParams.set("pageSize", "200");
      const response = parseAdminResponse(
        keyEventsResponseSchema,
        "keyEvents",
        await request(url.toString()),
      );
      return response.keyEvents ?? [];
    },

    async listCustomDimensions(propertyId: string) {
      const url = propertyUrl(
        GA4_ADMIN_API_BASE,
        propertyId,
        "customDimensions",
      );
      url.searchParams.set("pageSize", "200");
      const response = parseAdminResponse(
        customDimensionsResponseSchema,
        "customDimensions",
        await request(url.toString()),
      );
      return response.customDimensions ?? [];
    },

    async listCustomMetrics(propertyId: string) {
      const url = propertyUrl(GA4_ADMIN_API_BASE, propertyId, "customMetrics");
      url.searchParams.set("pageSize", "200");
      const response = parseAdminResponse(
        customMetricsResponseSchema,
        "customMetrics",
        await request(url.toString()),
      );
      return response.customMetrics ?? [];
    },
  };
}

const quotaStatusSchema = z.object({
  consumed: z.number().int(),
  remaining: z.number().int(),
});

const propertyQuotaSchema = z.object({
  tokensPerDay: quotaStatusSchema.optional(),
  tokensPerHour: quotaStatusSchema.optional(),
  concurrentRequests: quotaStatusSchema.optional(),
  serverErrorsPerProjectPerHour: quotaStatusSchema.optional(),
  potentiallyThresholdedRequestsPerHour: quotaStatusSchema.optional(),
  tokensPerProjectPerHour: quotaStatusSchema.optional(),
});

const dataTruncationReasonSchema = z.object({
  dataTruncationType: z.string().optional(),
  dataTruncationMessage: z.string().optional(),
  dataTruncationDate: z.iso.date().optional(),
  dataTruncationDateRanges: z
    .array(z.object({ startDate: z.iso.date(), endDate: z.iso.date() }))
    .optional(),
});

export type Ga4DataTruncationReason = z.infer<
  typeof dataTruncationReasonSchema
>;

const responseMetadataSchema = z.object({
  dataTruncationReasons: z.array(dataTruncationReasonSchema).optional(),
  dataLossFromOtherRow: z.boolean().optional(),
  samplingMetadatas: z
    .array(
      z.object({
        samplesReadCount: z.string(),
        samplingSpaceSize: z.string(),
      }),
    )
    .optional(),
  schemaRestrictionResponse: z
    .object({
      activeMetricRestrictions: z
        .array(
          z.object({
            metricName: z.string(),
            restrictedMetricTypes: z.array(z.string()).optional(),
          }),
        )
        .optional(),
    })
    .optional(),
  currencyCode: z.string().optional(),
  timeZone: z.string().optional(),
  emptyReason: z.string().optional(),
  subjectToThresholding: z.boolean().optional(),
});

const runReportResponseSchema = z.object({
  dimensionHeaders: z.array(z.object({ name: z.string() })).optional(),
  metricHeaders: z
    .array(z.object({ name: z.string(), type: z.string().optional() }))
    .optional(),
  rows: z
    .array(
      z.object({
        dimensionValues: z.array(z.object({ value: z.string() })).optional(),
        metricValues: z.array(z.object({ value: z.string() })).optional(),
      }),
    )
    .optional(),
  rowCount: z.number().int().nonnegative().optional(),
  metadata: responseMetadataSchema.optional(),
  propertyQuota: propertyQuotaSchema.optional(),
  kind: z.string().optional(),
});

const googleErrorSchema = z.object({
  error: z.object({
    message: z.string().optional(),
    details: z
      .array(
        z.object({
          reason: z.string().optional(),
          metadata: z.object({ service: z.string().optional() }).optional(),
        }),
      )
      .optional(),
  }),
});

export type Ga4RunReportResponse = z.infer<typeof runReportResponseSchema>;

export type Ga4RunReportRequest = {
  dateRanges: Array<{ startDate: string; endDate: string }>;
  dimensions: Array<{ name: string }>;
  metrics: Array<{ name: string }>;
  dimensionFilter?: unknown;
  metricFilter?: unknown;
  offset: string;
  limit: string;
  orderBys: Array<{
    metric?: { metricName: string };
    dimension?: { dimensionName: string };
    desc?: boolean;
  }>;
  keepEmptyRows: false;
  returnPropertyQuota: true;
};

function safeRetryAfter(response: Response): number | null {
  const value = response.headers.get("retry-after");
  if (!value || !/^\d+$/.test(value)) return null;
  return Math.min(Number(value), 86_400);
}

function dataMessageForStatus(status: number): string {
  if (status === 400) return "Google Analytics rejected this report.";
  if (status === 401) return "Google Analytics connection expired.";
  if (status === 403) return "Google Analytics denied access to this property.";
  if (status === 429) return "Google Analytics reporting quota was exhausted.";
  return "Google Analytics reporting is temporarily unavailable.";
}

async function readDataApiError(response: Response): Promise<Ga4DataApiError> {
  const body = await response
    .text()
    .then((responseBody) => responseBody.slice(0, MAX_ERROR_BODY_LENGTH))
    .catch(() => "");
  let googleError: z.infer<typeof googleErrorSchema>["error"] | null = null;
  try {
    const parsed = googleErrorSchema.safeParse(JSON.parse(body));
    if (parsed.success) googleError = parsed.data.error;
  } catch {
    // Non-JSON error pages intentionally collapse to status-only errors.
  }
  const details = googleError?.details ?? [];
  const upstreamReason =
    details.find(
      (detail) => detail.metadata?.service === "analyticsdata.googleapis.com",
    )?.reason ??
    details.find((detail) => detail.reason)?.reason ??
    null;
  if (response.status === 429) {
    // A 429's message names the limit Google applied. Messages for other
    // statuses can describe the account, so they never reach the logs.
    console.warn("ga4.report-rate-limited", {
      event: "ga4.report-rate-limited",
      message: googleError?.message?.slice(0, 500),
      reason: upstreamReason,
    });
  }
  return new Ga4DataApiError(
    response.status,
    dataMessageForStatus(response.status),
    safeRetryAfter(response),
    upstreamReason,
  );
}

export function createGa4DataClient(opts: {
  userId: string;
  ga4AccountId: string;
  propertyId: string;
}) {
  const propertyId = propertyIdSchema.parse(opts.propertyId);
  const access = memoizedGa4Access(opts);

  return {
    async runReport(
      request: Ga4RunReportRequest,
    ): Promise<Ga4RunReportResponse> {
      const { fetch: send, headers } = await access();
      for (let attempt = 0; ; attempt += 1) {
        let response: Response;
        try {
          response = await send(
            `${GA4_DATA_API_BASE}/${propertyId}:runReport`,
            {
              method: "POST",
              headers: {
                ...headers,
                "Content-Type": "application/json",
              },
              body: JSON.stringify(request),
              signal: AbortSignal.timeout(GA4_TIMEOUT_MS),
            },
          );
        } catch {
          throw new Ga4DataApiError(
            0,
            "Google Analytics reporting is temporarily unavailable.",
          );
        }
        if (response.ok) {
          try {
            return runReportResponseSchema.parse(await response.json());
          } catch {
            throw new Ga4MalformedResponseError();
          }
        }

        const error = await readDataApiError(response);
        if (error.status !== 429 || attempt === MAX_RATE_LIMIT_RETRIES) {
          throw error;
        }
        // 1–2 s, then 2–4 s. The jitter spreads out the retries of reports
        // that were refused together.
        const delayMs = 1000 * 2 ** attempt * (1 + Math.random());
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    },
  };
}
