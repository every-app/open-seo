import { env } from "cloudflare:workers";
import { createServerFn } from "@tanstack/react-start";
import { APIError } from "better-auth/api";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { getAuth, getHostedBaseUrl } from "@/lib/auth";
import {
  getAuthMode,
  isEveryAppAuthMode,
  isHostedAuthMode,
  usesBetterAuth,
} from "@/lib/auth-mode";
import { hasOrgPermission } from "@/lib/org-permissions";
import { getAccessOwnerEmails } from "@/server/auth/access-owners";
import { consumeInvitationSendBudget } from "@/server/auth/invitation-send-limit";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { transferOrganizationOwnership } from "@/server/auth/ownership-transfer";
import {
  listAccessMembers,
  listTeamPicks,
  resolveTeamAccess,
  setInvitationAccess,
  setTeamMemberAccess,
  teamProjectIdsSchema,
} from "@/server/auth/team-access";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { sendHostedInvitationEmail } from "@/server/email/loops";
import { ProjectService } from "@/server/features/projects/services/ProjectService";
import { AppError } from "@/server/lib/errors";
import { requireAuthenticatedContext } from "@/serverFunctions/middleware";

/** Teams, invitations and ownership live on the Every App gateway. */
function refuseBehindEveryAppGateway() {
  if (isEveryAppAuthMode(env.AUTH_MODE)) throw new AppError("NOT_FOUND");
}

/** Behind Cloudflare Access there is a team to manage only when
 *  ACCESS_OWNER_EMAILS separates owners from everyone else. */
function managesAccessTeam(role: string) {
  return (
    getAuthMode(env.AUTH_MODE) === "cloudflare_access" &&
    getAccessOwnerEmails() !== null &&
    hasOrgPermission(role, { member: ["update"] })
  );
}

// The client's source of truth for "who am I in this organization": the active
// org, the caller's role from their member row (resolved server-side by
// ensure-user), and every organization they belong to (for the switcher). Used
// to gate billing/team UI; the server functions and better-auth endpoints
// re-enforce every permission regardless.
//
// Behind an Every App gateway the gateway owns organizations, teams and
// invitations: the request's signed identity names the one organization and
// role, member rows are never listed or trusted, and the team functions below
// refuse (the UI that calls them is hosted-only).
export const getOrganizationContext = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedContext)
  .handler(async ({ context }) => {
    if (isEveryAppAuthMode(env.AUTH_MODE)) {
      const organizationName = "Organization";
      return {
        userId: context.userId,
        organizationId: context.organizationId,
        organizationName,
        role: context.role,
        hasTeam: false,
        organizations: [
          {
            organizationId: context.organizationId,
            organizationName,
            role: context.role,
          },
        ],
      };
    }
    const memberships = await AuthRepository.listMembershipsForUser(
      context.userId,
    );
    const active = memberships.find(
      (membership) => membership.organizationId === context.organizationId,
    );

    return {
      userId: context.userId,
      organizationId: context.organizationId,
      organizationName: active?.organizationName ?? "Organization",
      role: context.role,
      // Whether to show the Organization settings tab.
      hasTeam: usesBetterAuth(env.AUTH_MODE) || managesAccessTeam(context.role),
      organizations: memberships,
    };
  });

// Team data for the organization settings tab. Pending invitations are
// sensitive (invitee emails, inviter ids) and should only be visible to callers
// who can manage invitations; the server filters them here so the client cannot
// bypass the gate by calling the underlying endpoint directly. The same goes
// for which projects each member was picked for (projectIds; null opens
// every project).
export const getTeam = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedContext)
  .handler(async ({ context }) => {
    if (!usesBetterAuth(env.AUTH_MODE)) {
      if (!managesAccessTeam(context.role)) throw new AppError("NOT_FOUND");
      return {
        members: await listAccessMembers(context.organizationId),
        pendingInvitations: [],
      };
    }
    const fullOrganization = await getAuth().api.getFullOrganization({
      headers: getRequest().headers,
      query: { organizationId: context.organizationId },
    });
    if (!fullOrganization) {
      throw new AppError("NOT_FOUND");
    }

    const canViewInvitations = hasOrgPermission(context.role, {
      invitation: ["create"],
    });
    const now = Date.now();
    // Only for callers who manage the team; everyone else gets null.
    const picks = canViewInvitations
      ? await listTeamPicks(context.organizationId)
      : null;
    const pickedProjectIds = (role: string, picked: string[] | undefined) =>
      !picks || hasOrgPermission(role, { project: ["accessAll"] })
        ? null
        : (picked ?? []);
    const pendingInvitations = canViewInvitations
      ? (fullOrganization.invitations ?? [])
          .filter(
            (invitation) =>
              invitation.status === "pending" &&
              new Date(invitation.expiresAt).getTime() > now,
          )
          .map((invitation) => ({
            ...invitation,
            projectIds: pickedProjectIds(
              invitation.role ?? "member",
              picks?.byInvitation.get(invitation.id),
            ),
          }))
      : [];

    return {
      members: (fullOrganization.members ?? []).map((member) => ({
        ...member,
        projectIds: pickedProjectIds(
          member.role,
          picks?.byMember.get(member.id),
        ),
      })),
      pendingInvitations,
    };
  });

const switchOrganizationSchema = z.object({
  organizationId: z.string().min(1),
});

// Make one of the user's organizations active and persist the choice so the
// next sign-in lands in the same org (session hook reads
// user.lastActiveOrganizationId).
async function activateOrganization(userId: string, organizationId: string) {
  refuseBehindEveryAppGateway();
  const membership = await AuthRepository.getMembership(userId, organizationId);
  if (!membership) {
    throw new AppError("NOT_FOUND");
  }

  await getAuth().api.setActiveOrganization({
    headers: getRequest().headers,
    body: { organizationId },
  });
  await AuthRepository.setLastActiveOrganization(userId, organizationId);
}

export const switchOrganization = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(switchOrganizationSchema)
  .handler(async ({ data, context }) => {
    await activateOrganization(context.userId, data.organizationId);
    return { organizationId: data.organizationId };
  });

// A link to a project in another of the user's organizations opens it in that
// organization instead of bouncing to the active one's home page. Only when
// the user can open the project there: a member's unpicked project would
// otherwise reload into the same refusal.
export const switchToProjectOrganization = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(z.object({ projectId: z.string().min(1) }))
  .handler(async ({ data, context }) => {
    const organizationId = await ProjectService.getProjectOrganizationId(
      data.projectId,
    );
    const membership = organizationId
      ? await AuthRepository.getMembership(context.userId, organizationId)
      : null;
    const project =
      organizationId && membership
        ? await ProjectService.getAccessibleProject(
            { organizationId, userId: context.userId, role: membership.role },
            data.projectId,
          )
        : null;
    if (!organizationId || !project) throw new AppError("NOT_FOUND");
    await activateOrganization(context.userId, organizationId);
    return { organizationId };
  });

const sendInvitationSchema = z.object({
  email: z.string().email(),
  projectIds: teamProjectIdsSchema.refine((ids) => ids?.length !== 0),
});

// Invite (or re-invite) a teammate. better-auth creates the pending
// invitation — its server-side checks (inviter must be a member with invite
// permission, admin-only role lock, 20-pending cap) all still run — but the
// email is sent here rather than via the plugin's sendInvitationEmail
// callback: better-auth swallows throws from that callback, so a failed send
// would still read as "sent". Issue a new invitation, even on re-send, so
// an older link cannot inherit the new expiry with its previous role.
export const sendTeamInvitation = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(sendInvitationSchema)
  .handler(async ({ data, context }) => {
    refuseBehindEveryAppGateway();
    // Defense in depth: fail-closed locally before touching the rate-limit
    // budget or calling the plugin, so the budget cannot be exhausted by
    // low-privilege callers.
    requireOrgPermission(context, { invitation: ["create"] });

    // Validate the picks before the invitation is created or re-sent, so a
    // bad pick never leaves it half-changed.
    const access = await resolveTeamAccess(
      context.organizationId,
      data.projectIds,
    );

    await consumeInvitationSendBudget(context.organizationId, data.email);

    const invitation = await getAuth()
      .api.createInvitation({
        headers: getRequest().headers,
        body: {
          email: data.email,
          role: access.role,
          // Bind the invitation to the request's resolved org, not the session's
          // active-organization hint, which can be stale after a switch.
          organizationId: context.organizationId,
        },
      })
      .catch((error: unknown) => {
        // The invite dialog shows this one inline, next to the email.
        if (
          error instanceof APIError &&
          error.body?.code === "USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION"
        ) {
          throw new AppError("CONFLICT");
        }
        throw error;
      });

    await setInvitationAccess(invitation.id, access);

    const [inviter, memberships] = await Promise.all([
      AuthRepository.getHostedUser(context.userId),
      AuthRepository.listMembershipsForUser(context.userId),
    ]);
    const organizationName =
      memberships.find(
        (membership) => membership.organizationId === context.organizationId,
      )?.organizationName ?? "Organization";
    const inviteUrl = `${getHostedBaseUrl()}/accept-invitation/${invitation.id}`;

    // Password mode has no email transport: the inviter passes the link on.
    if (!isHostedAuthMode(env.AUTH_MODE)) {
      return { invitationId: invitation.id, inviteUrl };
    }

    try {
      await sendHostedInvitationEmail({
        email: data.email,
        inviteUrl,
        organizationName,
        inviterName: inviter?.name?.trim() || context.userEmail,
        inviterEmail: context.userEmail,
      });
    } catch (error) {
      // The invitation row exists and stays pending — surface the send
      // failure so the inviter retries instead of assuming it landed.
      console.error("Invitation email send failed:", error);
      throw new AppError("UPSTREAM_UNAVAILABLE");
    }

    return { invitationId: invitation.id, inviteUrl: undefined };
  });

const setMemberAccessSchema = z.object({
  memberId: z.string().min(1),
  projectIds: teamProjectIdsSchema,
});

// Every project (Admin) or only the picked ones (Member). Runs here rather
// than through better-auth's update-member-role so the role and the picked
// projects change together.
export const setMemberAccess = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(setMemberAccessSchema)
  .handler(async ({ data, context }) => {
    refuseBehindEveryAppGateway();
    requireOrgPermission(context, { member: ["update"] });
    await setTeamMemberAccess(context, data.memberId, data.projectIds);
    return { memberId: data.memberId };
  });

const transferOwnershipSchema = z.object({ memberId: z.string().min(1) });

// Owner-only. Runs here rather than through better-auth's update-member-role,
// which can't swap two roles atomically and refuses owner grants (see the
// beforeUpdateMemberRole hook in auth.ts).
export const transferOwnership = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(transferOwnershipSchema)
  .handler(async ({ data, context }) => {
    refuseBehindEveryAppGateway();
    await transferOrganizationOwnership(context, data.memberId);
    return { memberId: data.memberId };
  });
