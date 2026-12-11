import { noop } from "@tanstack/react-query";
import { queryClient } from "@/client/tanstack-db/queryClient";
import { googleConnectionOptions } from "@/client/features/integrations/googleProviders";
import { createFileRoute } from "@tanstack/react-router";
import { GoogleConnectionCard } from "@/client/features/integrations/GoogleConnectionCard";
import {
  AnalyticsSettings,
  analyticsSourcesOptions,
} from "@/client/features/analytics/AnalyticsSettings";
import { posthogConnectionOptions } from "@/client/features/analytics/PosthogConnectionCard";
import { plausibleConnectionOptions } from "@/client/features/analytics/PlausibleConnectionCard";
import { umamiConnectionOptions } from "@/client/features/analytics/UmamiConnectionCard";
import { CrawlerAccessSettings } from "@/client/features/settings/CrawlerAccessSettings";
import { EmbedSettings } from "@/client/features/embeds/EmbedSettings";
import { IndexNowSettings } from "@/client/features/settings/IndexNowSettings";

export const Route = createFileRoute(
  "/_app/p/$projectId/settings/integrations",
)({
  // A setup dialog can hold an unsaved API key or a pending disconnect.
  remountDeps: ({ params }) => params.projectId,
  loader: async ({ params }) => {
    // Start the connection checks on link intent without holding up navigation.
    void queryClient.prefetchQuery(
      googleConnectionOptions("gsc", params.projectId),
    );
    void queryClient.prefetchQuery(
      googleConnectionOptions("ga4", params.projectId),
    );
    void queryClient.prefetchQuery(posthogConnectionOptions(params.projectId));
    void queryClient.prefetchQuery(umamiConnectionOptions(params.projectId));
    void queryClient.prefetchQuery(
      plausibleConnectionOptions(params.projectId),
    );
    // Wait for the list to size the section. AnalyticsSettings handles a
    // failed query locally so the other integrations stay available.
    await queryClient
      .query(analyticsSourcesOptions(params.projectId))
      .catch(noop);
  },
  component: ProjectIntegrationsRoute,
});

function ProjectIntegrationsRoute() {
  const { projectId } = Route.useParams();

  return (
    <>
      {/* #search-console and #analytics are where old deep links to the
          settings index land (#google-analytics lands on #analytics). */}
      <section id="search-console" className="o-ws-anchor">
        <GoogleConnectionCard provider="gsc" projectId={projectId} />
      </section>

      <AnalyticsSettings projectId={projectId} />

      <EmbedSettings projectId={projectId} />

      <IndexNowSettings projectId={projectId} />

      <CrawlerAccessSettings projectId={projectId} />
    </>
  );
}
