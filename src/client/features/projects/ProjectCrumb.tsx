import { Link } from "@tanstack/react-router";
import type { ProjectSummary } from "./types";

export function ProjectCrumb({
  project,
}: {
  project: Pick<ProjectSummary, "id" | "name">;
}) {
  return (
    <Link
      className="o-crumb-link"
      to="/p/$projectId"
      params={{ projectId: project.id }}
      title={project.name}
    >
      {project.name}
    </Link>
  );
}
