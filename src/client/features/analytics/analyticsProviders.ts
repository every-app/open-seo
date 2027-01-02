import type { ComponentType, SVGProps } from "react";
import { posthogConnectionOptions } from "@/client/features/analytics/PosthogConnectionCard";
import { plausibleConnectionOptions } from "@/client/features/analytics/PlausibleConnectionCard";
import { simpleAnalyticsConnectionOptions } from "@/client/features/analytics/SimpleAnalyticsConnectionCard";
import { PlausibleLogo } from "@/client/features/analytics/PlausibleLogo";
import { SimpleAnalyticsLogo } from "@/client/features/analytics/SimpleAnalyticsLogo";
import { PosthogLogo } from "@/client/features/analytics/PosthogLogo";
import { umamiConnectionOptions } from "@/client/features/analytics/UmamiConnectionCard";
import { UmamiLogo } from "@/client/features/analytics/UmamiLogo";
import { GoogleAnalyticsLogo } from "@/client/features/integrations/GoogleProductLogos";
import {
  googleConnectionOptions,
  googleProviders,
} from "@/client/features/integrations/googleProviders";
import {
  ANALYTICS_PROVIDER_LABELS,
  AnalyticsProvider,
} from "@/shared/analytics";
import { disconnectPlausible } from "@/serverFunctions/plausible";
import { disconnectSimpleAnalytics } from "@/serverFunctions/simpleAnalytics";
import { disconnectPosthog } from "@/serverFunctions/posthog";
import { disconnectUmami } from "@/serverFunctions/umami";

/** How each analytics provider is named, drawn and managed in the app. */
export const ANALYTICS_PROVIDERS: Record<
  AnalyticsProvider,
  {
    name: string;
    Logo: ComponentType<SVGProps<SVGSVGElement>>;
    /** The menu item that changes what the project reads. */
    changeLabel: string;
    disconnect: (projectId: string) => Promise<unknown>;
    /** The query its connection card reads, refreshed when the project's
     *  analytics change. */
    connectionQueryKey: (projectId: string) => readonly unknown[];
  }
> = {
  [AnalyticsProvider.GoogleAnalytics]: {
    name: ANALYTICS_PROVIDER_LABELS[AnalyticsProvider.GoogleAnalytics].name,
    Logo: GoogleAnalyticsLogo,
    changeLabel: "Change property",
    disconnect: googleProviders.ga4.disconnect,
    connectionQueryKey: (projectId) =>
      googleConnectionOptions("ga4", projectId).queryKey,
  },
  [AnalyticsProvider.PostHog]: {
    name: ANALYTICS_PROVIDER_LABELS[AnalyticsProvider.PostHog].name,
    Logo: PosthogLogo,
    changeLabel: "Change project",
    disconnect: (projectId) => disconnectPosthog({ data: { projectId } }),
    connectionQueryKey: (projectId) =>
      posthogConnectionOptions(projectId).queryKey,
  },
  [AnalyticsProvider.Umami]: {
    name: ANALYTICS_PROVIDER_LABELS[AnalyticsProvider.Umami].name,
    Logo: UmamiLogo,
    changeLabel: "Change website",
    disconnect: (projectId) => disconnectUmami({ data: { projectId } }),
    connectionQueryKey: (projectId) =>
      umamiConnectionOptions(projectId).queryKey,
  },
  [AnalyticsProvider.Plausible]: {
    name: ANALYTICS_PROVIDER_LABELS[AnalyticsProvider.Plausible].name,
    Logo: PlausibleLogo,
    changeLabel: "Change site",
    disconnect: (projectId) => disconnectPlausible({ data: { projectId } }),
    connectionQueryKey: (projectId) =>
      plausibleConnectionOptions(projectId).queryKey,
  },
  [AnalyticsProvider.SimpleAnalytics]: {
    name: ANALYTICS_PROVIDER_LABELS[AnalyticsProvider.SimpleAnalytics].name,
    Logo: SimpleAnalyticsLogo,
    changeLabel: "Change site",
    disconnect: (projectId) =>
      disconnectSimpleAnalytics({ data: { projectId } }),
    connectionQueryKey: (projectId) =>
      simpleAnalyticsConnectionOptions(projectId).queryKey,
  },
};
