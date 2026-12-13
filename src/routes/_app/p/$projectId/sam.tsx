import { createFileRoute, redirect } from "@tanstack/react-router";

// Old chat bookmarks now lead to instructions for connecting an agent.
export const Route = createFileRoute("/_app/p/$projectId/sam")({
  beforeLoad: () => {
    throw redirect({ to: "/ai", search: {}, replace: true });
  },
});
