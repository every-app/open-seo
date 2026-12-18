import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { CaretRightIcon } from "@phosphor-icons/react";
import { WorkspacePage } from "@/client/features/settings/optic/layout";
import { projectsQueryOptions } from "./projectQueries";
import { SettingsTabs } from "./SettingsTabs";

export function ProjectSettingsPage({
  projectId,
  dock,
  children,
}: {
  projectId: string;
  dock?: ReactNode;
  children: ReactNode;
}) {
  const projectsQuery = useQuery(projectsQueryOptions());
  const project = projectsQuery.data?.find((entry) => entry.id === projectId);

  return (
    <WorkspacePage
      title="Settings"
      nav={<SettingsTabs projectId={projectId} />}
      dock={dock}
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
