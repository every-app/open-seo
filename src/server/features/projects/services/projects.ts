import type {
  ArchiveProjectInput,
  CreateProjectInput,
  ArchivedProjectInput,
  SetProjectWebsiteInput,
  UpdateProjectInput,
} from "@/types/schemas/projects";
import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { normalizeBacklinksTarget } from "@/server/lib/dataforseoBacklinksTarget";
import { isUniqueViolation } from "@/db/isUniqueViolation";
import { AppError } from "@/server/lib/errors";
import { assertLanguageForLocation } from "@/server/lib/market";
import { getLanguageCode } from "@/shared/keyword-locations";
import { hasOrgPermission } from "@/lib/org-permissions";
import { usesBetterAuthServer } from "@/server/lib/runtime-env";

/** Who is asking for a project: the caller's organization, user and role. */
type ProjectAccess = { organizationId: string; userId: string; role: string };

function mapProject(project: {
  id: string;
  name: string;
  brandName: string | null;
  domain: string | null;
  locationCode: number;
  languageCode: string;
  createdAt: string;
}) {
  return {
    id: project.id,
    name: project.name,
    brandName: project.brandName,
    domain: project.domain,
    // Default market for the project's data calls (MCP tools and the web UI
    // fall back to these when a call omits locationCode/languageCode).
    locationCode: project.locationCode,
    languageCode: project.languageCode,
    createdAt: project.createdAt,
  };
}

/**
 * Resolves a market input into the columns to write. A location with no
 * language snaps to that location's native language; the schemas forbid the
 * reverse, so the pair is always resolvable without reading the stored row.
 */
function resolveMarketInput(input: {
  locationCode?: number;
  languageCode?: string;
}): { locationCode: number; languageCode: string } | undefined {
  if (input.locationCode == null) return undefined;
  const locationCode = input.locationCode;
  const languageCode = input.languageCode ?? getLanguageCode(locationCode);
  assertLanguageForLocation(locationCode, languageCode);
  return { locationCode, languageCode };
}

// The projects table's only unique index guards the auto-created ("Default",
// null) singleton. A UNIQUE violation while writing exactly that name/domain
// therefore means one already exists — gating on the input (not just the error
// string) keeps this from misclassifying any unrelated failure.
function isReservedDefaultConflict(
  error: unknown,
  input: { name: string; domain?: string },
) {
  return input.name === "Default" && !input.domain && isUniqueViolation(error);
}

const RESERVED_DEFAULT_MESSAGE =
  'A project named "Default" with no domain already exists. Pick a different name or add a domain.';

// Owners and admins open every project in their organization. A member opens
// only the projects picked for them, which live beside OpenSEO's own member
// rows (hosted and password modes). Behind an Every App gateway there are no
// member rows to pick from, so its members keep every project.
export async function isLimitedToPickedProjects(role: string) {
  return (
    !hasOrgPermission(role, { project: ["accessAll"] }) &&
    (await usesBetterAuthServer())
  );
}

/** The canonical project-access check: the live project, if this caller may
 *  open it, else null. */
export async function getAccessibleProject(
  access: ProjectAccess,
  projectId: string,
) {
  return (await isLimitedToPickedProjects(access.role))
    ? ProjectRepository.getProjectForMember(
        projectId,
        access.organizationId,
        access.userId,
      )
    : ProjectRepository.getProjectForOrganization(
        projectId,
        access.organizationId,
      );
}

export async function listProjects(access: ProjectAccess) {
  const rows = (await isLimitedToPickedProjects(access.role))
    ? await ProjectRepository.listProjectsForMember(
        access.organizationId,
        access.userId,
      )
    : await ProjectRepository.listProjects(access.organizationId);
  return rows.map(mapProject);
}

// Source of truth for "which projects can this caller open", guaranteeing the
// org at least one. Count-based — never matches on the "Default" name — so
// renaming the last project does not cause a spurious second Default to be
// created on next visit. A member with no projects picked gets none.
export async function listProjectsEnsuringOne(access: ProjectAccess) {
  const existing = await listProjects(access);
  if (existing.length > 0 || (await isLimitedToPickedProjects(access.role))) {
    return existing;
  }

  await ProjectRepository.tryCreateDefaultProject(access.organizationId);
  return listProjects(access);
}

/**
 * Validates and canonicalizes a project domain (lowercase bare host, www and
 * protocol/path stripped) with the same rules the backlink fetch will apply
 * later, so junk fails at save time instead of at the first paid call.
 * Undefined passes through — updateProject uses that to clear the domain.
 */
function normalizeProjectDomain(domain: string | undefined) {
  if (domain === undefined) return undefined;
  try {
    return normalizeBacklinksTarget(domain, { scope: "domain" }).apiTarget;
  } catch {
    throw new AppError(
      "VALIDATION_ERROR",
      "Enter a valid domain, like acme.com.",
    );
  }
}

export async function createProject(
  organizationId: string,
  input: CreateProjectInput,
) {
  try {
    const row = await ProjectRepository.createProject(
      organizationId,
      input.name,
      normalizeProjectDomain(input.domain),
      resolveMarketInput(input),
    );
    return mapProject(row);
  } catch (error) {
    if (isReservedDefaultConflict(error, input)) {
      throw new AppError("CONFLICT", RESERVED_DEFAULT_MESSAGE);
    }
    throw error;
  }
}

export async function updateProject(
  organizationId: string,
  input: UpdateProjectInput,
) {
  try {
    const row = await ProjectRepository.updateProject(
      input.projectId,
      organizationId,
      {
        name: input.name,
        brandName: input.brandName,
        domain: normalizeProjectDomain(input.domain),
        market: resolveMarketInput(input),
      },
    );
    return mapProject(row);
  } catch (error) {
    if (isReservedDefaultConflict(error, input)) {
      throw new AppError("CONFLICT", RESERVED_DEFAULT_MESSAGE);
    }
    throw error;
  }
}

export async function archiveProject(
  organizationId: string,
  input: ArchiveProjectInput,
) {
  const remaining = await ProjectRepository.countProjects(organizationId);
  if (remaining <= 1) {
    throw new AppError("CONFLICT", "You can't archive your only project.");
  }

  await ProjectRepository.archiveProject(input.projectId, organizationId);
  return { success: true };
}

export async function listArchivedProjects(organizationId: string) {
  const rows = await ProjectRepository.listArchivedProjects(organizationId);
  return rows.map(mapProject);
}

export async function restoreProject(
  organizationId: string,
  input: ArchivedProjectInput,
) {
  try {
    await ProjectRepository.restoreProject(
      input.archivedProjectId,
      organizationId,
    );
  } catch (error) {
    // The Default singleton index is the only unique index on projects, and
    // restore only writes archived_at — so a UNIQUE failure can only mean an
    // active Default/no-domain project already exists.
    if (isUniqueViolation(error)) {
      throw new AppError(
        "CONFLICT",
        'An active project named "Default" with no domain already exists. Rename it first, then restore this one.',
      );
    }
    throw error;
  }
  return { success: true };
}

export async function getProjectForOrganization(
  organizationId: string,
  projectId: string,
) {
  const project = await ProjectRepository.getProjectForOrganization(
    projectId,
    organizationId,
  );
  if (!project) {
    throw new AppError("NOT_FOUND");
  }

  return mapProject(project);
}

/** The organization a live project belongs to, without scoping to one. Only
 *  for picking which of the caller's organizations to open; access to the
 *  project itself is still checked against that organization. */
export async function getProjectOrganizationId(projectId: string) {
  const project = await ProjectRepository.getProjectById(projectId);
  return project?.organizationId ?? null;
}

export async function setProjectWebsite(
  organizationId: string,
  input: SetProjectWebsiteInput,
) {
  const domain = normalizeProjectDomain(input.domain);
  if (!domain) throw new AppError("VALIDATION_ERROR", "Enter a valid domain.");
  assertLanguageForLocation(input.locationCode, input.languageCode);
  const row = await ProjectRepository.updateProjectWebsite(
    input.projectId,
    organizationId,
    domain,
    { locationCode: input.locationCode, languageCode: input.languageCode },
  );
  return mapProject(row);
}
