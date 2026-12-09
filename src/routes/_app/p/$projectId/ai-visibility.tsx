import { createFileRoute, Outlet } from "@tanstack/react-router";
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
  const { projectId } = Route.useParams();
  return (
    // Each page owns its scroll (Optic's PageFrame); the gates' own screens
    // get the page's gutter from the area stylesheet.
    <div className="o-area-ai-visibility" key={projectId}>
      <ProjectWebsiteGate projectId={projectId}>
        <AiResearchSetupGate projectId={projectId}>
          <Outlet />
        </AiResearchSetupGate>
      </ProjectWebsiteGate>
    </div>
  );
}
