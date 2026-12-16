import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/p/$projectId/brand-lookup")({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: "/p/$projectId/ai-visibility",
      params: { projectId: params.projectId },
      search: {},
      replace: true,
    });
  },
});
