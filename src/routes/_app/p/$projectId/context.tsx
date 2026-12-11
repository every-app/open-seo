import { createFileRoute } from "@tanstack/react-router";
import { ContextPage } from "@/client/features/reports/context/ContextPage";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/p/$projectId/context")({
  head: () => pageHead("Context"),
  component: ProjectContextRoute,
});

function ProjectContextRoute() {
  const { projectId } = Route.useParams();
  // Keyed, so no draft, open form or edit state carries over when the project
  // switches under the page.
  return <ContextPage key={projectId} projectId={projectId} />;
}
