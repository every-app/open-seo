import { ProjectSettingsPage } from "@/client/features/projects/ProjectPage";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { ProjectGeneralSettings } from "@/client/features/projects/ProjectGeneralSettings";

// The connection cards used to live on this page and were linked to by anchor.
// Those links are still in the wild (older emails, agent output), so forward
// them to the sub-page that now owns the cards. Google Analytics now sits in
// its Analytics section.
const MOVED_TO_INTEGRATIONS: Record<string, string> = {
  "search-console": "search-console",
  "google-analytics": "analytics",
};

export const Route = createFileRoute("/_app/p/$projectId/settings/")({
  beforeLoad: ({ params, location }) => {
    const hash = location.hash.replace(/^#/, "");
    const target = MOVED_TO_INTEGRATIONS[hash];
    if (!target) return;

    throw redirect({
      to: "/p/$projectId/settings/integrations",
      params: { projectId: params.projectId },
      hash: target,
      replace: true,
    });
  },
  component: ProjectGeneralSettingsRoute,
});

function ProjectGeneralSettingsRoute() {
  const { projectId } = Route.useParams();
  return (
    <ProjectSettingsPage projectId={projectId}>
      <ProjectGeneralSettings projectId={projectId} />
    </ProjectSettingsPage>
  );
}
