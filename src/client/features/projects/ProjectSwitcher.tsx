import * as React from "react";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { Link, useRouter } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { findLast } from "remeda";
import { FoldersIcon, GearSixIcon, PlusIcon } from "@phosphor-icons/react";
import { setLastProjectId } from "@/client/lib/active-project";
import { CreateProjectModal } from "@/client/features/projects/CreateProjectModal";
import {
  useIsLimitedToPickedProjects,
  useOrgPermission,
} from "@/client/features/team/organizationQueries";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxSeparator,
  ComboboxTrigger,
} from "@/client/components/ui/combobox";
import { cn } from "cn";
import { Btn, btnClass } from "@/client/components/optic";
import { LOCATIONS } from "@/shared/keyword-locations";
import type { ProjectSummary } from "./types";

const SEARCH_THRESHOLD = 8;

function matchesProject(project: ProjectSummary, query: string) {
  const needle = query.trim().toLowerCase();
  return (
    project.name.toLowerCase().includes(needle) ||
    Boolean(project.domain?.toLowerCase().includes(needle))
  );
}

function sharesDomainAcrossCountries(
  project: ProjectSummary,
  projects: ProjectSummary[],
) {
  return (
    project.domain !== null &&
    projects.some(
      (other) =>
        other.domain === project.domain &&
        other.locationCode !== project.locationCode,
    )
  );
}

export function ProjectSwitcher({
  activeProjectId,
  ready,
  onCloseDrawer,
}: {
  activeProjectId: string | null;
  /** The session is confirmed, so the projects list can load. */
  ready: boolean;
  onCloseDrawer?: () => void;
}) {
  const router = useRouter();
  const [creating, setCreating] = React.useState(false);
  const canCreateProject = useOrgPermission({ project: ["create"] });
  const canManageProjects = !useIsLimitedToPickedProjects();
  const [open, setOpen] = React.useState(false);
  const projectsQuery = useQuery({ ...projectsQueryOptions(), enabled: ready });
  const projects = projectsQuery.data ?? [];
  const activeProject =
    projects.find((project) => project.id === activeProjectId) ?? null;

  if (projectsQuery.isPending) {
    // The loaded switcher's box: a name line and a domain line, so nothing
    // moves when the projects arrive. Both keep two lines' height, so a
    // project without a domain doesn't lift the nav.
    return (
      <div
        className="flex min-h-[50px] items-stretch rounded-lg border border-sidebar-border bg-card"
        aria-busy
      >
        <div className="flex min-w-0 flex-1 flex-col py-1.5 pr-3 pl-[7px]">
          <span className="flex h-5 items-center">
            <span className="o-ghost" style={{ width: 112, height: 10 }} />
          </span>
          <span className="flex h-4 items-center">
            <span className="o-ghost" style={{ width: 80, height: 8 }} />
          </span>
        </div>
      </div>
    );
  }

  const handleSelect = (project: ProjectSummary) => {
    setOpen(false);
    onCloseDrawer?.();
    if (project.id === activeProjectId) return;
    setLastProjectId(project.id);
    // Keep the current section when it exists in the new project. Detail
    // routes refer to entities in the old project and fall back to the section.
    const stayable = findLast(
      router.state.matches,
      (match) =>
        match.fullPath.includes("$projectId") &&
        match.fullPath
          .split("/")
          .every(
            (segment) => !segment.startsWith("$") || segment === "$projectId",
          ),
    );
    const template = stayable?.fullPath ?? "/p/$projectId";
    void router.navigate({
      href: template.split("$projectId").join(project.id).replace(/\/$/, ""),
    });
  };

  return (
    <>
      <Combobox
        items={projects}
        value={activeProject}
        itemToStringLabel={(project) => project.name}
        isItemEqualToValue={(project, value) => project.id === value.id}
        filter={projects.length >= SEARCH_THRESHOLD ? matchesProject : null}
        autoHighlight
        open={open}
        onOpenChange={setOpen}
        onValueChange={(project) => {
          if (project) handleSelect(project);
        }}
      >
        {/* The switcher is the one place the page names its project, so the
            name gets the whole row and wraps rather than being cut. Project
            settings lives in its menu. */}
        <ComboboxTrigger
          aria-label="Switch project"
          className="flex min-h-[50px] w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-sidebar-border bg-card py-1.5 pr-2.5 pl-[7px] text-left hover:bg-accent [&>svg]:shrink-0"
        >
          <span className="flex min-w-0 flex-col">
            <span className="line-clamp-3 text-sm font-medium [overflow-wrap:anywhere]">
              {activeProject?.name ?? "Select project"}
            </span>
            {activeProject?.domain ? (
              <span className="truncate text-xs text-muted-foreground">
                {activeProject.domain}
              </span>
            ) : null}
          </span>
        </ComboboxTrigger>
        <ComboboxContent className="w-(--anchor-width)">
          {projects.length >= SEARCH_THRESHOLD ? (
            <ComboboxInput
              className="w-auto"
              placeholder="Find project…"
              aria-label="Filter projects"
              showTrigger={false}
            />
          ) : null}
          {projects.length > 0 ? (
            <ComboboxEmpty>No projects match.</ComboboxEmpty>
          ) : null}
          <ComboboxList className="max-h-[min(60vh,21rem)]">
            {(project: ProjectSummary) => (
              <ComboboxItem key={project.id} value={project}>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{project.name}</span>
                  {project.domain ? (
                    <span className="truncate text-xs text-muted-foreground">
                      {project.domain}
                    </span>
                  ) : null}
                </span>
                {sharesDomainAcrossCountries(project, projects) &&
                LOCATIONS[project.locationCode] ? (
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                    {LOCATIONS[project.locationCode]}
                  </span>
                ) : null}
              </ComboboxItem>
            )}
          </ComboboxList>
          {activeProject || canCreateProject || canManageProjects ? (
            <>
              <ComboboxSeparator className="mx-0 my-0" />
              <div className="grid gap-0.5 p-1">
                {activeProject ? (
                  <Link
                    to="/p/$projectId/settings"
                    params={{ projectId: activeProject.id }}
                    className={cn(btnClass("quiet"), "o-switcher-action")}
                    onClick={() => {
                      setOpen(false);
                      onCloseDrawer?.();
                    }}
                  >
                    <GearSixIcon aria-hidden />
                    Project settings
                  </Link>
                ) : null}
                {canCreateProject ? (
                  <Btn
                    variant="quiet"
                    className="o-switcher-action"
                    icon={<PlusIcon aria-hidden />}
                    onClick={() => {
                      setOpen(false);
                      setCreating(true);
                    }}
                  >
                    New project
                  </Btn>
                ) : null}
                {canManageProjects ? (
                  <Link
                    to="/projects"
                    className={cn(btnClass("quiet"), "o-switcher-action")}
                    onClick={() => {
                      setOpen(false);
                      onCloseDrawer?.();
                    }}
                  >
                    <FoldersIcon aria-hidden />
                    Manage projects
                  </Link>
                ) : null}
              </div>
            </>
          ) : null}
        </ComboboxContent>
      </Combobox>
      {creating ? (
        <CreateProjectModal
          onClose={() => {
            setCreating(false);
            onCloseDrawer?.();
          }}
        />
      ) : null}
    </>
  );
}
