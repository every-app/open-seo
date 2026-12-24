import { createFileRoute } from "@tanstack/react-router";
import { ContextPage } from "@/client/features/reports/context/ContextPage";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/p/$projectId/settings/context")({
  head: () => pageHead("Context"),
  remountDeps: ({ params }) => params.projectId,
  component: ProjectContextRoute,
});

function ProjectContextRoute() {
  const { projectId } = Route.useParams();
  return <ContextPage projectId={projectId} />;
}
