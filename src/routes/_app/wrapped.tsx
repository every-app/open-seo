import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { QueryError } from "@/client/components/QueryState";
import { PageLoading } from "@/client/components/Spinner";
import { StatusScreen } from "@/client/components/StatusScreen";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { getLastProjectId } from "@/client/lib/active-project";
import { UNEXPECTED_ERROR_MESSAGE } from "@/client/lib/error-messages";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/wrapped")({
  head: () => pageHead("SEO Wrapped"),
  component: WrappedRedirect,
});

// The link shared slides carry: the visitor's own deck, for the project they
// last opened or their first one.
function WrappedRedirect() {
  const navigate = useNavigate();
  const lastProjectId = getLastProjectId();
  const projectsQuery = useQuery({
    ...projectsQueryOptions(),
    enabled: !lastProjectId,
  });
  const projectId = lastProjectId ?? projectsQuery.data?.[0]?.id;

  useEffect(() => {
    if (!projectId) return;
    void navigate({
      to: "/p/$projectId/wrapped",
      params: { projectId },
      replace: true,
    });
  }, [projectId, navigate]);

  if (projectsQuery.isError) {
    return (
      <StatusScreen>
        <QueryError
          error={projectsQuery.error}
          fallback={UNEXPECTED_ERROR_MESSAGE}
          onRetry={() => void projectsQuery.refetch()}
          isRetrying={projectsQuery.isFetching}
        />
      </StatusScreen>
    );
  }
  return <PageLoading />;
}
