import { createFileRoute, Outlet } from "@tanstack/react-router";
import { ProjectPage } from "@/client/features/projects/ProjectPage";
import { SettingsTabs } from "@/client/features/projects/SettingsTabs";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/p/$projectId/settings")({
  head: () => pageHead("Project settings"),
  component: ProjectSettingsLayout,
});

function ProjectSettingsLayout() {
  const { projectId } = Route.useParams();

  return (
    <ProjectPage
      projectId={projectId}
      title="Settings"
      nav={<SettingsTabs projectId={projectId} />}
    >
      <Outlet />
    </ProjectPage>
  );
}
