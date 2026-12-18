import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/p/$projectId/settings")({
  head: () => pageHead("Project settings"),
});
