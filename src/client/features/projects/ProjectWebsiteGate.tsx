import { useReadOnly } from "@/client/features/team/readOnly";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { ProjectWebsiteSetup } from "@/client/features/projects/ProjectWebsiteSetup";
import { QueryError } from "@/client/components/QueryState";
import { GateFrame, GateLoading } from "./GateFrame";

export function ProjectWebsiteGate({
  projectId,
  children,
}: {
  projectId: string;
  children: ReactNode;
}) {
  const readOnly = useReadOnly();
  const query = useQuery(projectsQueryOptions());
  // Nothing while it loads: the page or the setup screen follows in a moment.
  if (query.isPending) return <GateLoading />;
  if (query.isError)
    return (
      <QueryError
        fallback="Couldn't load your project."
        error={query.error}
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  const project = query.data.find((row) => row.id === projectId);
  if (!project) return null;
  if (project.domain || readOnly) return children;
  return (
    <GateFrame>
      <ProjectWebsiteSetup projectId={projectId} />
    </GateFrame>
  );
}
