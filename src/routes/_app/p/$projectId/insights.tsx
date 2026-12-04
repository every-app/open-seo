import { createFileRoute } from "@tanstack/react-router";
import { InsightDashboardsPage } from "@/client/features/insight-dashboards/InsightDashboardsPage";

export const Route = createFileRoute("/_app/p/$projectId/insights")({
  component: InsightDashboardsRoute,
});

function InsightDashboardsRoute() {
  const { projectId } = Route.useParams();
  return <InsightDashboardsPage projectId={projectId} />;
}
