import { createFileRoute } from "@tanstack/react-router";
import { CatalogPage } from "@/client/features/catalog/CatalogPage";

export const Route = createFileRoute("/_app/p/$projectId/catalog")({
  component: CatalogRoute,
});

function CatalogRoute() {
  const { projectId } = Route.useParams();
  return <CatalogPage projectId={projectId} />;
}
