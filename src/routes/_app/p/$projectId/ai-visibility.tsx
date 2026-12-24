import { useReadOnly } from "@/client/features/team/readOnly";
import { Tool } from "@/client/navigation/items";
import { ToolPageHead } from "@/client/navigation/ToolPageHead";
import { createFileRoute, Outlet, useMatch } from "@tanstack/react-router";
import { GateHeadProvider } from "@/client/features/projects/GateFrame";
import { DESCRIPTION as TRACKING_DESCRIPTION } from "@/client/features/ai-visibility/TrackingParts";
import { RESEARCH_DESCRIPTION } from "@/client/features/ai-visibility/PromptResearchPage";
import { AiResearchSetupGate } from "@/client/features/ai-visibility/AiResearchSetupGate";
import {
  aiResearchSetupQueryOptions,
  aiTrackerQueryOptions,
} from "@/client/features/ai-visibility/shared";
import { ProjectWebsiteGate } from "@/client/features/projects/ProjectWebsiteGate";
import { queryClient } from "@/client/tanstack-db/queryClient";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/p/$projectId/ai-visibility")({
  head: () => pageHead("Prompt Tracking"),
  // The setup gate below mounts only after the website gate, and each page
  // here only after setup. Start setup and the tracker every page reads
  // together on link intent and on a full load, without holding up navigation.
  loader: ({ params }) => {
    void queryClient.prefetchQuery(
      aiResearchSetupQueryOptions(params.projectId),
    );
    void queryClient.prefetchQuery(aiTrackerQueryOptions(params.projectId));
  },
  component: AiVisibilityLayout,
});

function AiVisibilityLayout() {
  const readOnly = useReadOnly();
  const { projectId } = Route.useParams();
  const research = useMatch({
    from: "/_app/p/$projectId/ai-visibility/research",
    shouldThrow: false,
    select: () => true,
  });
  const gateHead = (
    <ToolPageHead
      tool={Tool.AiVisibility}
      description={research ? RESEARCH_DESCRIPTION : TRACKING_DESCRIPTION}
    />
  );
  return (
    // Each page owns its scroll (Optic's PageFrame); the gates' own screens
    // get the page's gutter from the area stylesheet.
    <div className="o-area-ai-visibility" key={projectId}>
      {readOnly ? (
        <Outlet />
      ) : (
        <GateHeadProvider value={gateHead}>
          <ProjectWebsiteGate projectId={projectId}>
            <AiResearchSetupGate
              projectId={projectId}
              intro={
                research
                  ? {
                      title: "Find the prompts worth tracking",
                      body: "We’ll research your brand, then suggest the questions people ask AI about your market and the sites the answers cite.",
                    }
                  : undefined
              }
            >
              <Outlet />
            </AiResearchSetupGate>
          </ProjectWebsiteGate>
        </GateHeadProvider>
      )}
    </div>
  );
}
