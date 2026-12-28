import { createFileRoute } from "@tanstack/react-router";
import { ReportsListPage } from "@/client/features/reports/ReportsListPage";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/p/$projectId/reports/")({
  head: () => pageHead("Reports"),
  component: ReportsRoute,
});

function ReportsRoute() {
  const { projectId } = Route.useParams();
  return <ReportsListPage key={projectId} projectId={projectId} />;
}
