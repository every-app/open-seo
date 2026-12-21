import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import type { EnsuredUserContext } from "@/middleware/ensure-user/types";
import { getAccessOwnerEmails } from "@/server/auth/access-owners";
import { TeamAccessRepository } from "@/server/auth/repositories/TeamAccessRepository";
import { AppError } from "@/server/lib/errors";

// A teammate opens every project (Admin) or only the picked ones (Member).
// null picks every project. Only an edit may pick none.
export const teamProjectIdsSchema = z.array(z.string().min(1)).nullable();

type TeamProjectIds = z.infer<typeof teamProjectIdsSchema>;

type TeamAccess = { role: "admin" | "member"; projectIds: string[] };

/** Validates the picks and resolves them to a role and project ids. */
export async function resolveTeamAccess(
  organizationId: string,
  projectIds: TeamProjectIds,
): Promise<TeamAccess> {
  if (projectIds === null) return { role: "admin", projectIds: [] };
  const picked = [...new Set(projectIds)];
  const inOrganization = new Set(
    await TeamAccessRepository.listOrganizationProjectIds(organizationId),
  );
  if (!picked.every((id) => inOrganization.has(id))) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Pick projects from this organization.",
    );
  }
  return { role: "member", projectIds: picked };
}

/** Sets what a just-created (or re-sent) invitation grants. */
export async function setInvitationAccess(
  invitationId: string,
  access: TeamAccess,
) {
  await TeamAccessRepository.setInvitationAccess(
    invitationId,
    access.role,
    access.projectIds,
  );
}

export async function setTeamMemberAccess(
  context: EnsuredUserContext,
  memberId: string,
  projectIds: TeamProjectIds,
) {
  const target = await TeamAccessRepository.getMemberInOrganization(
    memberId,
    context.organizationId,
  );
  if (!target) throw new AppError("NOT_FOUND");
  // The owner always opens every project, and narrowing your own access
  // would lock you out of the team settings you're using.
  if (
    target.userId === context.userId ||
    hasOrgPermission(target.role, { billing: ["manage"] })
  ) {
    throw new AppError("FORBIDDEN");
  }
  const access = await resolveTeamAccess(context.organizationId, projectIds);
  await TeamAccessRepository.setMemberAccess(
    memberId,
    access.role,
    access.projectIds,
  );
}

function groupById(rows: { id: string; projectId: string }[]) {
  const byId = new Map<string, string[]>();
  for (const { id, projectId } of rows) {
    byId.set(id, [...(byId.get(id) ?? []), projectId]);
  }
  return byId;
}

/** The projects picked for each member and pending invitation, by id. */
export async function listTeamPicks(organizationId: string) {
  const { memberPicks, invitationPicks } =
    await TeamAccessRepository.listOrganizationPicks(organizationId);
  return {
    byMember: groupById(memberPicks),
    byInvitation: groupById(invitationPicks),
  };
}

/** Cloudflare Access mode: the people who have signed in and aren't listed as
 *  owners, with the projects each one opens (null opens every project). */
export async function listAccessMembers(organizationId: string) {
  const [members, picks] = await Promise.all([
    TeamAccessRepository.listMembers(organizationId),
    listTeamPicks(organizationId),
  ]);
  const ownerEmails = getAccessOwnerEmails();
  return members
    .filter(({ user }) => !ownerEmails?.has(user.email.toLowerCase()))
    .map((member) => ({
      ...member,
      projectIds: hasOrgPermission(member.role, { project: ["accessAll"] })
        ? null
        : (picks.byMember.get(member.id) ?? []),
    }));
}
