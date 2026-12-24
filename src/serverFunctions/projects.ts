import { waitUntil } from "cloudflare:workers";
import { DashboardFirstAuditService } from "@/server/features/dashboard/services/DashboardFirstAuditService";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { ProjectService } from "@/server/features/projects/services/ProjectService";
import { WeeklyReportRepository } from "@/server/features/weekly-report/WeeklyReportRepository";
import { captureMetaSetupStep, MetaSetupEvent } from "@/server/referrals/meta";
import {
  requireAuthenticatedContext,
  requireAuthenticatedRead,
  requireProjectContext,
  requireProjectRead,
} from "@/serverFunctions/middleware";
import {
  archiveProjectSchema,
  createProjectSchema,
  archivedProjectSchema,
  setProjectWebsiteSchema,
  updateProjectSchema,
} from "@/types/schemas/projects";
import { z } from "zod";

const projectScopedSchema = z.object({ projectId: z.string().min(1) });

export const getProjects = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedRead)
  .handler(async ({ context }) =>
    ProjectService.listProjectsEnsuringOne(context),
  );

export const createProject = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(createProjectSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { project: ["create"] });
    const project = await ProjectService.createProject(
      context.organizationId,
      data,
    );
    const initialAudit = await DashboardFirstAuditService.start(
      project.id,
      project.domain,
      { ...context, projectId: project.id },
    );
    if (project.domain) {
      await captureMetaSetupStep(
        MetaSetupEvent.WebsiteAdded,
        context.organizationId,
        getRequest(),
      );
    }
    return { ...project, initialAudit };
  });

export const updateProject = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(updateProjectSchema)
  .handler(async ({ data, context }) => {
    const project = await ProjectService.updateProject(
      context.organizationId,
      data,
    );
    const initialAudit =
      project.domain !== context.project.domain
        ? await DashboardFirstAuditService.start(
            project.id,
            project.domain,
            context,
          )
        : null;
    if (project.domain && !context.project.domain) {
      await captureMetaSetupStep(
        MetaSetupEvent.WebsiteAdded,
        context.organizationId,
        getRequest(),
      );
    }
    return { ...project, initialAudit };
  });

// Onboarding's website step. Starting the first audit checks DNS and probes
// the site, which takes seconds on a slow host, so it runs after the response
// and the wizard moves on at once. start() skips projects that already have an
// audit and logs its own failures.
export const saveOnboardingWebsite = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(setProjectWebsiteSchema)
  .handler(async ({ data, context }) => {
    const project = await ProjectService.updateProject(context.organizationId, {
      ...data,
      // Name the auto-created project after the site it now tracks.
      name:
        context.project.name === "Default" ? data.domain : context.project.name,
    });
    waitUntil(
      DashboardFirstAuditService.start(project.id, project.domain, context),
    );
    if (!context.project.domain) {
      await captureMetaSetupStep(
        MetaSetupEvent.WebsiteAdded,
        context.organizationId,
        getRequest(),
      );
    }
    return project;
  });

export const archiveProject = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(archiveProjectSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { project: ["delete"] });
    return ProjectService.archiveProject(context.organizationId, data);
  });

// The list names every archived project in the organization, so a member
// limited to picked projects gets none.
export const getArchivedProjects = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedRead)
  .handler(async ({ context }) =>
    (await ProjectService.isLimitedToPickedProjects(context.role))
      ? []
      : ProjectService.listArchivedProjects(context.organizationId),
  );

export const restoreProject = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(archivedProjectSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { project: ["delete"] });
    return ProjectService.restoreProject(context.organizationId, data);
  });

export const deleteArchivedProject = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(archivedProjectSchema)
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, { project: ["delete"] });
    return ProjectService.deleteArchivedProject(context.organizationId, data);
  });

export const getProjectAccess = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedRead)
  .validator(projectScopedSchema)
  .handler(async ({ data, context }) => {
    return ProjectService.getProjectForOrganization(
      context.organizationId,
      data.projectId,
    );
  });

// The browser remembers the last project for the landing redirect; the server
// keeps a copy for what runs without a browser, the weekly report email.
export const rememberLastProject = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(projectScopedSchema)
  .handler(({ context }) =>
    WeeklyReportRepository.setLastProjectId(context.userId, context.projectId),
  );
