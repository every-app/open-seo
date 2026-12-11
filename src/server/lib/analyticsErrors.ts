/**
 * Stable error codes for every analytics provider's reports. Server
 * functions, MCP tools and SAM map them to the same discriminated output.
 */
export enum AnalyticsErrorCode {
  ValidationError = "validation_error",
  NotConnected = "analytics_not_connected",
  OptionUnsupported = "analytics_option_unsupported",
  Ga4NotConnected = "ga4_not_connected",
  Ga4ReconnectRequired = "ga4_reconnect_required",
  Ga4PropertyInaccessible = "ga4_property_inaccessible",
  Ga4ReportIncompatible = "ga4_report_incompatible",
  Ga4QuotaExhausted = "ga4_quota_exhausted",
  Ga4UpstreamUnavailable = "ga4_upstream_unavailable",
  Ga4MalformedResponse = "ga4_malformed_response",
  // Shared by every provider that connects with an API key.
  KeyRejected = "analytics_key_rejected",
  SiteInaccessible = "analytics_site_inaccessible",
  RateLimited = "analytics_rate_limited",
  UpstreamUnavailable = "analytics_upstream_unavailable",
  MalformedResponse = "analytics_malformed_response",
}

/** Codes that mean the project's connection needs a person in Settings. */
export const ANALYTICS_RECONNECT_CODES: ReadonlySet<AnalyticsErrorCode> =
  new Set([
    AnalyticsErrorCode.NotConnected,
    AnalyticsErrorCode.Ga4NotConnected,
    AnalyticsErrorCode.Ga4ReconnectRequired,
    AnalyticsErrorCode.Ga4PropertyInaccessible,
    AnalyticsErrorCode.KeyRejected,
    AnalyticsErrorCode.SiteInaccessible,
  ]);

export class AnalyticsReportError extends Error {
  constructor(
    public readonly code: AnalyticsErrorCode,
    message: string,
    public readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = "AnalyticsReportError";
  }
}
