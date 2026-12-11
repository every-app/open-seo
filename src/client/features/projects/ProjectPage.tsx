import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { CaretRightIcon } from "@phosphor-icons/react";
import { WorkspacePage } from "@/client/features/settings/optic/layout";
import { projectsQueryOptions } from "./projectQueries";

/**
 * A page about one project: "Projects › project › title", then the page. The
 * project's name links to its dashboard.
 */
export function ProjectPage({
  projectId,
  title,
  nav,
  children,
}: {
  projectId: string;
  title: string;
  nav?: ReactNode;
  children: ReactNode;
}) {
  const projectsQuery = useQuery(projectsQueryOptions());
  const project = projectsQuery.data?.find((entry) => entry.id === projectId);

  return (
    <WorkspacePage
      title={title}
      nav={nav}
      parent={
        <>
          <Link className="o-crumb-link" to="/projects">
            Projects
          </Link>
          <CaretRightIcon aria-hidden />
          {project ? (
            <Link
              className="o-crumb-link"
              to="/p/$projectId"
              params={{ projectId }}
            >
              {project.name}
            </Link>
          ) : (
            <span className="o-ghost" style={{ width: 72, height: 10 }} />
          )}
        </>
      }
    >
      {children}
    </WorkspacePage>
  );
}
