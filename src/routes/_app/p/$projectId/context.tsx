import { createFileRoute, redirect } from "@tanstack/react-router";

// Old report and agent links can point straight to a field in Context.
export const Route = createFileRoute("/_app/p/$projectId/context")({
  beforeLoad: ({ params, location }) => {
    throw redirect({
      to: "/p/$projectId/settings/context",
      params,
      hash: location.hash,
      replace: true,
    });
  },
});
