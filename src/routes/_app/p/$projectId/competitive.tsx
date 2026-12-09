import { createFileRoute } from "@tanstack/react-router";
import { CompetitivePage } from "@/client/features/competitive/CompetitivePage";

export const Route = createFileRoute("/_app/p/$projectId/competitive")({
  component: CompetitiveRoute,
});

function CompetitiveRoute() {
  const { projectId } = Route.useParams();
  return <CompetitivePage projectId={projectId} />;
}
