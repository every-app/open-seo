import { ProjectSettingsPage } from "@/client/features/projects/ProjectPage";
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
import { rybbitConnectionOptions } from "@/client/features/analytics/RybbitConnectionCard";
import { umamiConnectionOptions } from "@/client/features/analytics/UmamiConnectionCard";
import { CrawlerAccessSettings } from "@/client/features/settings/CrawlerAccessSettings";
import { EmbedSettings } from "@/client/features/embeds/EmbedSettings";
import { IndexNowSettings } from "@/client/features/settings/IndexNowSettings";

export const Route = createFileRoute(
  "/_app/p/$projectId/settings/integrations",
)({
  // A setup dialog can hold an unsaved API key or a pending disconnect.
  remountDeps: ({ params }) => params.projectId,
  loader: ({ params }) => {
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
    void queryClient.prefetchQuery(rybbitConnectionOptions(params.projectId));
    // AnalyticsSettings reserves its own rows. A slow list must not
    // block the Search Console card or the independent IndexNow check.
    void queryClient.prefetchQuery(analyticsSourcesOptions(params.projectId));
  },
  component: ProjectIntegrationsRoute,
});

function ProjectIntegrationsRoute() {
  const { projectId } = Route.useParams();

  return (
    <ProjectSettingsPage projectId={projectId}>
      {/* #search-console and #analytics are where old deep links to the
          settings index land (#google-analytics lands on #analytics). */}
      <section id="search-console" className="o-ws-anchor">
        <GoogleConnectionCard provider="gsc" projectId={projectId} />
      </section>

      <AnalyticsSettings projectId={projectId} />

      <IndexNowSettings projectId={projectId} />

      <CrawlerAccessSettings projectId={projectId} />

      <EmbedSettings projectId={projectId} />
    </ProjectSettingsPage>
  );
}
