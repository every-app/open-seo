import { createFileRoute, Outlet } from "@tanstack/react-router";
import { pageHead } from "@/client/lib/pageHead";
import leafletCss from "leaflet/dist/leaflet.css?url";
import { distanceUnitQueryOptions } from "@/client/features/settings/distanceUnitQueries";
import { queryClient } from "@/client/tanstack-db/queryClient";

export const Route = createFileRoute("/_app/p/$projectId/local-seo")({
  head: () => ({
    ...pageHead("Local SEO"),
    links: [{ rel: "stylesheet", href: leafletCss }],
  }),
  // Distances show in the user's unit (see useDistanceUnit).
  loader: () => queryClient.ensureQueryData(distanceUnitQueryOptions()),
  component: LocalSeoLayout,
});

/** Each page draws its own Optic frame; this scopes the area's styles. */
function LocalSeoLayout() {
  return (
    <div className="o-area-local-seo h-full">
      <Outlet />
    </div>
  );
}
