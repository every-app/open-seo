import { queryClient } from "@/client/tanstack-db/queryClient";
import { googleConnectionOptions } from "@/client/features/integrations/googleProviders";
import { createFileRoute } from "@tanstack/react-router";
import { GoogleConnectionCard } from "@/client/features/integrations/GoogleConnectionCard";
import { CrawlerAccessSettings } from "@/client/features/settings/CrawlerAccessSettings";
import { BingConnectionCard } from "@/client/features/bing/BingConnectionCard";
import { bingConnectionOptions } from "@/client/features/bing/bingQueries";
import { SitemapCoverageNotice } from "@/client/features/sitemaps/SitemapCoverageNotice";
import { UmamiConnectionCard } from "@/client/features/umami/UmamiConnectionCard";
import { umamiConnectionOptions } from "@/client/features/umami/umamiQueries";
import { EmbedSettings } from "@/client/features/embeds/EmbedSettings";

export const Route = createFileRoute(
  "/_app/p/$projectId/settings/integrations",
)({
  loader: ({ params }) => {
    // Start the database checks on link intent without holding up navigation.
    void queryClient.prefetchQuery(
      googleConnectionOptions("gsc", params.projectId),
    );
    void queryClient.prefetchQuery(
      googleConnectionOptions("ga4", params.projectId),
    );
    void queryClient.prefetchQuery(bingConnectionOptions(params.projectId));
    void queryClient.prefetchQuery(umamiConnectionOptions(params.projectId));
  },
  component: ProjectIntegrationsRoute,
});

function ProjectIntegrationsRoute() {
  const { projectId } = Route.useParams();

  return (
    <>
      {/* The ids are the targets old #search-console / #google-analytics deep
          links are redirected to from the settings index. Each card's title
          names its integration, so the sections carry no heading. */}
      <div className="o-ws-pair">
        <section id="search-console" className="o-ws-anchor">
          <GoogleConnectionCard
            provider="gsc"
            projectId={projectId}
            notice={
              <SitemapCoverageNotice projectId={projectId} engine="google" />
            }
          />
        </section>
        <section id="google-analytics" className="o-ws-anchor">
          <GoogleConnectionCard provider="ga4" projectId={projectId} />
        </section>
      </div>

      <div className="o-ws-pair">
        <section id="bing-webmaster" className="o-ws-anchor">
          <BingConnectionCard
            projectId={projectId}
            notice={
              <SitemapCoverageNotice projectId={projectId} engine="bing" />
            }
          />
        </section>
        <section id="umami" className="o-ws-anchor">
          <UmamiConnectionCard projectId={projectId} />
        </section>
      </div>

      <EmbedSettings projectId={projectId} />

      <CrawlerAccessSettings projectId={projectId} />
    </>
  );
}
