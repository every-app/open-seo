/**
 * The analytics sources a project can read. A project can connect several and
 * reads the active one. Adding a provider: see
 * docs/maintainers/adding-an-analytics-provider.md.
 */
export enum AnalyticsProvider {
  GoogleAnalytics = "google_analytics",
  PostHog = "posthog",
  Umami = "umami",
  Plausible = "plausible",
  Rybbit = "rybbit",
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
  AnalyticsProvider.Umami,
  AnalyticsProvider.Plausible,
  AnalyticsProvider.Rybbit,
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
  [AnalyticsProvider.Umami]: { name: "Umami", siteNoun: "website" },
  [AnalyticsProvider.Plausible]: { name: "Plausible", siteNoun: "site" },
  [AnalyticsProvider.Rybbit]: { name: "Rybbit", siteNoun: "site" },
};

/** PostHog's cloud regions. A self-hosted instance has its own origin. */
export enum PosthogCloudHost {
  Us = "https://us.posthog.com",
  Eu = "https://eu.posthog.com",
}

/** Umami Cloud's API origin. A self-hosted instance has its own origin. */
export const UMAMI_CLOUD_HOST = "https://api.umami.is";

/** Plausible Cloud's origin. Community Edition has its own. */
export const PLAUSIBLE_CLOUD_HOST = "https://plausible.io";

/** Rybbit Cloud's origin. A self-hosted instance has its own origin. */
export const RYBBIT_CLOUD_HOST = "https://app.rybbit.io";

/** Why an API-key provider couldn't be reached with what a person entered. */
export enum AnalyticsSetupProblem {
  HostRejected = "host_rejected",
  SelfHostedUnavailable = "self_hosted_unavailable",
  KeyRejected = "key_rejected",
  /** The account's plan doesn't include API access. */
  PlanRequired = "plan_required",
  SiteNotFound = "site_not_found",
  Unreachable = "unreachable",
}

/** How the dashboard's analytics card formats one headline number. */
export enum DashboardMetricFormat {
  Count = "count",
  Percent = "percent",
}
