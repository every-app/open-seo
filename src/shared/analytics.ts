/**
 * The analytics sources a project can read. A project can connect several and
 * reads the active one. Adding a provider: see
 * docs/maintainers/adding-an-analytics-provider.md.
 */
export enum AnalyticsProvider {
  GoogleAnalytics = "google_analytics",
  PostHog = "posthog",
}

/** Providers that connect with an API key, stored in analytics_key_connections. */
export type ApiKeyAnalyticsProvider = Exclude<
  AnalyticsProvider,
  AnalyticsProvider.GoogleAnalytics
>;

/** The order providers are listed and offered in. */
export const ANALYTICS_PROVIDER_ORDER = [
  AnalyticsProvider.GoogleAnalytics,
  AnalyticsProvider.PostHog,
] as const satisfies readonly AnalyticsProvider[];

/** How each provider is named, and what it calls the thing a project reads. */
export const ANALYTICS_PROVIDER_LABELS: Record<
  AnalyticsProvider,
  { name: string; siteNoun: string }
> = {
  [AnalyticsProvider.GoogleAnalytics]: {
    name: "Google Analytics",
    siteNoun: "property",
  },
  [AnalyticsProvider.PostHog]: { name: "PostHog", siteNoun: "project" },
};

/** PostHog's cloud regions. A self-hosted instance has its own origin. */
export enum PosthogCloudHost {
  Us = "https://us.posthog.com",
  Eu = "https://eu.posthog.com",
}

/** Why an API-key provider couldn't be reached with what a person entered. */
export enum AnalyticsSetupProblem {
  HostRejected = "host_rejected",
  SelfHostedUnavailable = "self_hosted_unavailable",
  KeyRejected = "key_rejected",
  SiteNotFound = "site_not_found",
  Unreachable = "unreachable",
}

/** How the dashboard's analytics card formats one headline number. */
export enum DashboardMetricFormat {
  Count = "count",
  Percent = "percent",
}
