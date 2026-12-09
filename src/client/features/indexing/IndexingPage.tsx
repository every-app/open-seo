import { useQuery } from "@tanstack/react-query";
import { Panel } from "@/client/components/optic";
import { QueryState } from "@/client/components/QueryState";
import {
  GhostRows,
  WorkspacePage,
} from "@/client/features/settings/optic/layout";
import { SitemapsCard } from "@/client/features/sitemaps/SitemapsCard";
import { getIndexingSetup } from "@/serverFunctions/indexing";
import { GoogleIndexingApiCard } from "./GoogleIndexingApiCard";
import { GoogleIndexingSection } from "./GoogleIndexingSection";
import { IndexingAutomationCard } from "./IndexingAutomationCard";
import { IndexingLogSection } from "./IndexingLogSection";
import { indexingQueryKeys } from "./indexingShared";
import { IndexNowKeyCard } from "./IndexNowKeyCard";
import { SitemapCandidatesCard } from "./SitemapCandidatesCard";
import { SubmitUrlsCard } from "./SubmitUrlsCard";
import { UpstreamOutageAlert } from "./UpstreamOutageAlert";

export function IndexingPage({ projectId }: { projectId: string }) {
  const setup = useQuery({
    queryKey: indexingQueryKeys.setup(projectId),
    queryFn: () => getIndexingSetup({ data: { projectId } }),
  });

  return (
    <WorkspacePage
      wide
      title="Indexing"
      description="Keep Google and Bing registered with your sitemaps, see which sitemap URLs Google has indexed, tell Bing and the other IndexNow engines about new and changed pages, and keep a record of every notice. Google does not take part in IndexNow."
    >
      <SitemapsCard projectId={projectId} />
      <GoogleIndexingSection projectId={projectId} />
      <QueryState
        query={setup}
        errorFallback="Could not load indexing setup."
        loading={
          <Panel className="fk-ix-wait">
            <GhostRows rows={4} label="Loading indexing setup" />
          </Panel>
        }
      >
        {(data) => (
          <>
            <UpstreamOutageAlert outages={data.outages} />
            <div className="fk-pair">
              <IndexNowKeyCard projectId={projectId} setup={data} />
              <IndexingAutomationCard projectId={projectId} setup={data} />
            </div>
            <div className="fk-pair">
              {data.canManage && <SubmitUrlsCard projectId={projectId} />}
              <SitemapCandidatesCard
                projectId={projectId}
                canManage={data.canManage}
              />
            </div>
            <GoogleIndexingApiCard projectId={projectId} setup={data} />
          </>
        )}
      </QueryState>
      <IndexingLogSection projectId={projectId} />
    </WorkspacePage>
  );
}
