import { createFileRoute, Outlet } from "@tanstack/react-router";
import { pageHead } from "@/client/lib/pageHead";
import { currencyQueryOptions } from "@/client/features/settings/currencyQueries";
import { queryClient } from "@/client/tanstack-db/queryClient";

export const Route = createFileRoute("/_app/p/$projectId/rank-tracking")({
  head: () => pageHead("Rank Tracking"),
  // CPC shows in the user's currency (see useMoney).
  loader: () => queryClient.ensureQueryData(currencyQueryOptions()),
  component: RankTrackingLayout,
});

// Each page draws its own Optic frame; this root scopes the area's styles.
function RankTrackingLayout() {
  return (
    <div className="o-area-rank-tracking rt-root">
      <Outlet />
    </div>
  );
}
