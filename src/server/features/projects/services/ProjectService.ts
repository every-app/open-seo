import {
  archiveProject,
  createProject,
  getAccessibleProject,
  getProjectForOrganization,
  getProjectOrganizationId,
  isLimitedToPickedProjects,
  listArchivedProjects,
  listProjects,
  listProjectsEnsuringOne,
  restoreProject,
  setProjectWebsite,
  updateProject,
} from "@/server/features/projects/services/projects";
import { deleteArchivedProject } from "@/server/features/projects/services/deleteProject";

export const ProjectService = {
  listProjects,
  listProjectsEnsuringOne,
  createProject,
  updateProject,
  setProjectWebsite,
  archiveProject,
  restoreProject,
  deleteArchivedProject,
  listArchivedProjects,
  getProjectForOrganization,
  getAccessibleProject,
  getProjectOrganizationId,
  isLimitedToPickedProjects,
} as const;
