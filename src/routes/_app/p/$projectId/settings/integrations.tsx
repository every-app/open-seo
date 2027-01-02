import { ProjectSettingsPage } from "@/client/features/projects/ProjectPage";
import { queryClient } from "@/client/tanstack-db/queryClient";
import { googleConnectionOptions } from "@/client/features/integrations/googleProviders";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { SearchConsoleSettings } from "@/client/features/integrations/SearchConsoleSettings";
import {
  WebsiteSettings,
  websiteConnectionsOptions,
} from "@/client/features/integrations/WebsiteSettings";
import {
  AnalyticsSettings,
  analyticsSourcesOptions,
} from "@/client/features/analytics/AnalyticsSettings";
import { posthogConnectionOptions } from "@/client/features/analytics/PosthogConnectionCard";
import { plausibleConnectionOptions } from "@/client/features/analytics/PlausibleConnectionCard";
import { simpleAnalyticsConnectionOptions } from "@/client/features/analytics/SimpleAnalyticsConnectionCard";
import { umamiConnectionOptions } from "@/client/features/analytics/UmamiConnectionCard";
import { CrawlerAccessSettings } from "@/client/features/settings/CrawlerAccessSettings";
import { IndexNowSettings } from "@/client/features/settings/IndexNowSettings";
import { Section } from "@/client/features/settings/optic/layout";
import { WebsiteConnectError, WebsiteProvider } from "@/shared/websites";

export const Route = createFileRoute(
  "/_app/p/$projectId/settings/integrations",
)({
  // How a website builder's consent page sent the member back.
  validateSearch: z.object({
    website: z.enum(WebsiteProvider).optional().catch(undefined),
    websiteError: z.enum(WebsiteConnectError).optional().catch(undefined),
  }),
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
    void queryClient.prefetchQuery(
      simpleAnalyticsConnectionOptions(params.projectId),
    );
    // Each row waits for its own connection. A slow list must not block
    // Search Console or the independent IndexNow check.
    void queryClient.prefetchQuery(analyticsSourcesOptions(params.projectId));
    void queryClient.prefetchQuery(websiteConnectionsOptions(params.projectId));
  },
  component: ProjectIntegrationsRoute,
});

function ProjectIntegrationsRoute() {
  const { projectId } = Route.useParams();
  const { website, websiteError } = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <ProjectSettingsPage projectId={projectId}>
      {/* #search-console and #analytics are where old deep links to the
          settings index land (#google-analytics lands on #analytics), and
          agents link to #indexnow. */}
      <SearchConsoleSettings projectId={projectId} />
      <AnalyticsSettings projectId={projectId} />
      <WebsiteSettings
        projectId={projectId}
        returned={
          website ? { provider: website, error: websiteError } : undefined
        }
        onReturnSeen={() => void navigate({ search: {}, replace: true })}
      />
      <Section title="Indexing and crawling" flush>
        <IndexNowSettings projectId={projectId} />
        <CrawlerAccessSettings projectId={projectId} />
      </Section>
    </ProjectSettingsPage>
  );
}
