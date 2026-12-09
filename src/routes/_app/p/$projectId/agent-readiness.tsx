import { createFileRoute } from "@tanstack/react-router";
import { AgentReadinessPage } from "@/client/features/agent-readiness/AgentReadinessPage";

export const Route = createFileRoute("/_app/p/$projectId/agent-readiness")({
  component: AgentReadinessRoute,
});

function AgentReadinessRoute() {
  const { projectId } = Route.useParams();
  return <AgentReadinessPage projectId={projectId} />;
}
