import {
  AnalyticsApiError,
  AnalyticsMalformedResponseError,
  SelfHostedAddressRejectedError,
  SelfHostedUnavailableError,
} from "@/server/lib/analyticsApiErrors";
import {
  AnalyticsErrorCode,
  AnalyticsReportError,
} from "@/server/lib/analyticsErrors";
import {
  ANALYTICS_PROVIDER_LABELS,
  AnalyticsSetupProblem,
  type ApiKeyAnalyticsProvider,
} from "@/shared/analytics";

/** Why setup couldn't reach the provider with the address and key entered. */
export function setupProblem(error: unknown): AnalyticsSetupProblem {
  if (error instanceof SelfHostedAddressRejectedError)
    return AnalyticsSetupProblem.HostRejected;
  if (error instanceof SelfHostedUnavailableError)
    return AnalyticsSetupProblem.SelfHostedUnavailable;
  if (error instanceof AnalyticsApiError) {
    if (error.status === 401 || error.status === 403)
      return AnalyticsSetupProblem.KeyRejected;
    if (error.status === 402) return AnalyticsSetupProblem.PlanRequired;
    if (error.status === 404) return AnalyticsSetupProblem.SiteNotFound;
  }
  return AnalyticsSetupProblem.Unreachable;
}

/**
 * A report failure as the shared analytics error codes. `reconnectHint` tells
 * a person what key to connect with when the saved one is rejected.
 */
export function mapApiKeyProviderError(
  error: unknown,
  provider: ApiKeyAnalyticsProvider,
  reconnectHint: string,
): never {
  const { name, siteNoun } = ANALYTICS_PROVIDER_LABELS[provider];
  if (error instanceof AnalyticsReportError) throw error;
  if (error instanceof SelfHostedAddressRejectedError) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.SiteInaccessible,
      error.message,
    );
  }
  if (error instanceof AnalyticsMalformedResponseError) {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.MalformedResponse,
      error.message,
    );
  }
  if (error instanceof AnalyticsApiError) {
    if (error.status === 401 || error.status === 403) {
      throw new AnalyticsReportError(
        AnalyticsErrorCode.KeyRejected,
        `${name} rejected the saved API key. ${reconnectHint}`,
      );
    }
    if (error.status === 402) {
      throw new AnalyticsReportError(
        AnalyticsErrorCode.KeyRejected,
        `The ${name} account's plan no longer includes API access.`,
      );
    }
    if (error.status === 404) {
      throw new AnalyticsReportError(
        AnalyticsErrorCode.SiteInaccessible,
        `The connected ${name} ${siteNoun} no longer exists or the saved key can't see it.`,
      );
    }
    if (error.status === 429) {
      throw new AnalyticsReportError(
        AnalyticsErrorCode.RateLimited,
        `${name}'s request limit for this ${siteNoun} is used up for now.`,
        error.retryAfterSeconds,
      );
    }
    if (error.status >= 500) {
      throw new AnalyticsReportError(
        AnalyticsErrorCode.UpstreamUnavailable,
        `${name} is temporarily unavailable.`,
      );
    }
    // Any other status means OpenSEO sent a request the provider refused: a
    // bug here.
    throw error;
  }
  if (error instanceof Error && error.name === "TimeoutError") {
    throw new AnalyticsReportError(
      AnalyticsErrorCode.UpstreamUnavailable,
      `${name} didn't answer in time.`,
    );
  }
  throw error;
}
