import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useState } from "react";
import { UserPlusIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn, ConfirmAction, DataGrid } from "@/client/components/optic";
import {
  GhostRows,
  LoadError,
  Note,
  Section,
} from "@/client/features/settings/optic/layout";
import { EditAccessModal } from "@/client/features/team/EditAccessModal";
import {
  InviteTeammateModal,
  announceInvitation,
  inviteErrorMessage,
} from "@/client/features/team/InviteTeammateModal";
import { organizationContextQueryOptions } from "@/client/features/team/organizationQueries";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import {
  InvitationMenu,
  MemberMenu,
  teamColumns,
  type Invitation,
  type Member,
  type TeamRow,
} from "@/client/features/team/TeamTableRows";
import { TransferOwnershipModal } from "@/client/features/team/TransferOwnershipModal";
import { captureClientEvent } from "@/client/lib/posthog";
import { authClient, useSession } from "@/lib/auth-client";
import { usesBetterAuthClient } from "@/lib/auth-mode";
import { hasOrgPermission } from "@/lib/org-permissions";
import { getTeam, sendTeamInvitation } from "@/serverFunctions/organization";

const RESEND_KEY = ["team", "resend-invitation"];
const REMOVE_KEY = ["team", "remove-member"];
const CANCEL_KEY = ["team", "cancel-invitation"];

// Every in-flight call for one action, so each row stays disabled while its
// own request runs even when another row starts the same action.
function usePendingVariables(mutationKey: string[]) {
  return useMutationState({
    filters: { mutationKey, status: "pending" },
    select: (mutation) => mutation.state.variables,
  });
}

// The Organization tab of account settings: who has access to the active org.
export function TeamSettings() {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [transferTarget, setTransferTarget] = useState<Member | null>(null);
  const [accessTarget, setAccessTarget] = useState<Member | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Member | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Invitation | null>(null);

  const orgContextQuery = useQuery(organizationContextQueryOptions());

  const teamQuery = useQuery({
    queryKey: ["organization-team", orgContextQuery.data?.organizationId],
    queryFn: () => getTeam(),
    enabled: orgContextQuery.data?.organizationId !== undefined,
  });

  const refreshTeam = () =>
    queryClient.invalidateQueries({
      queryKey: ["organization-team", orgContextQuery.data?.organizationId],
    });

  const projectsQuery = useQuery(projectsQueryOptions());
  const projectNames = new Map(
    (projectsQuery.data ?? []).map((project) => [project.id, project.name]),
  );

  // Same server call as inviting: for an already-pending address it re-mails
  // the same link with a refreshed expiry and the same access.
  const resendMutation = useMutation({
    mutationKey: RESEND_KEY,
    mutationFn: (invitationId: string) => {
      const invitation = pendingInvitations.find(
        (pending) => pending.id === invitationId,
      );
      if (!invitation) throw new Error("The invitation is no longer pending");
      return sendTeamInvitation({
        data: { email: invitation.email, projectIds: invitation.projectIds },
      });
    },
    onSuccess: (result) => {
      captureClientEvent("team:invitation_resend");
      announceInvitation(result, "Invitation resent");
      void refreshTeam();
    },
    onError: (error: Error) => {
      toast.error(inviteErrorMessage(error));
    },
  });

  const removeMemberMutation = useMutation({
    mutationKey: REMOVE_KEY,
    mutationFn: async (memberId: string) => {
      const result = await authClient.organization.removeMember({
        memberIdOrEmail: memberId,
      });
      if (result.error) {
        throw new Error(result.error.message || "Failed to remove the member");
      }
    },
    onSuccess: () => {
      captureClientEvent("team:member_remove");
      toast.success("Member removed");
      void refreshTeam();
    },
  });

  const cancelInvitationMutation = useMutation({
    mutationKey: CANCEL_KEY,
    mutationFn: async (invitationId: string) => {
      const result = await authClient.organization.cancelInvitation({
        invitationId,
      });
      if (result.error) {
        throw new Error(
          result.error.message || "Failed to cancel the invitation",
        );
      }
    },
    onSuccess: () => {
      captureClientEvent("team:invitation_cancel");
      toast.success("Invitation canceled");
      void refreshTeam();
    },
  });

  const pendingResends = usePendingVariables(RESEND_KEY);
  const pendingRemovals = usePendingVariables(REMOVE_KEY);
  const pendingCancels = usePendingVariables(CANCEL_KEY);

  const role = orgContextQuery.data?.role ?? "member";
  const canManageTeam = hasOrgPermission(role, { invitation: ["create"] });
  // billing:manage is the owner-only statement (organization:delete is
  // disabled app-wide, so it would read as a dead capability).
  const isOwner = hasOrgPermission(role, { billing: ["manage"] });

  // Behind Cloudflare Access, the Access policy adds and removes people.
  const hasInvitations = usesBetterAuthClient();

  const members = teamQuery.data?.members ?? [];
  const pendingInvitations = teamQuery.data?.pendingInvitations ?? [];

  // The team query waits on the org context, so a failed context would
  // otherwise leave the team ghosts up for good. A failed refetch keeps the
  // loaded list, with the error above it.
  const failedQuery = [orgContextQuery, teamQuery].find(
    (query) => query.isError,
  );
  const loadError = failedQuery ? (
    <LoadError
      error={failedQuery.error}
      fallback="We couldn't load your team right now."
      onRetry={() => void failedQuery.refetch()}
      retrying={failedQuery.isFetching}
    />
  ) : null;

  const rows: TeamRow[] = [
    ...members.map((member) => ({
      kind: "member" as const,
      id: member.id,
      member,
      isSelf: member.userId === session?.user?.id,
    })),
    ...pendingInvitations.map((invitation) => ({
      kind: "invitation" as const,
      id: invitation.id,
      invitation,
    })),
  ];

  return (
    <Section
      title="Members"
      count={teamQuery.data ? rows.length : undefined}
      flush
      className="o-ws-team"
      actions={
        canManageTeam && hasInvitations ? (
          <Btn
            variant="primary"
            size="sm"
            icon={<UserPlusIcon aria-hidden />}
            onClick={() => setIsInviteOpen(true)}
          >
            Invite teammate
          </Btn>
        ) : null
      }
    >
      {orgContextQuery.isSuccess && !canManageTeam ? (
        <Note>
          Ask an organization owner or admin to invite or remove teammates.
        </Note>
      ) : null}
      {hasInvitations ? null : (
        <Note>
          People appear here after they first sign in through Cloudflare Access.
          They open no projects until you edit their access. Owners are set in
          ACCESS_OWNER_EMAILS and aren&apos;t listed.
        </Note>
      )}
      {loadError}

      {failedQuery &&
      failedQuery.data === undefined ? null : teamQuery.isPending ? (
        <GhostRows rows={3} label="Loading your team" />
      ) : (
        <DataGrid
          label="Members"
          columns={teamColumns(projectNames)}
          rows={rows}
          getRowId={(row) => row.id}
          actionsWidth="48px"
          actionsVisible
          rowActions={(row) =>
            row.kind === "member" ? (
              <MemberMenu
                member={row.member}
                isSelf={row.isSelf}
                canManageTeam={canManageTeam}
                isOwner={isOwner}
                isRemoving={pendingRemovals.includes(row.member.id)}
                onRemove={() => setRemoveTarget(row.member)}
                onEditAccess={() => setAccessTarget(row.member)}
                onTransferOwnership={() => setTransferTarget(row.member)}
              />
            ) : canManageTeam ? (
              <InvitationMenu
                invitation={row.invitation}
                isResending={pendingResends.includes(row.invitation.id)}
                isCanceling={pendingCancels.includes(row.invitation.id)}
                onResend={() => resendMutation.mutate(row.invitation.id)}
                onCancel={() => setCancelTarget(row.invitation)}
              />
            ) : null
          }
        />
      )}

      {removeTarget ? (
        <ConfirmAction
          title={`Remove ${removeTarget.user.email} from this organization?`}
          confirmLabel="Remove member"
          onClose={() => setRemoveTarget(null)}
          onConfirm={() => {
            setRemoveTarget(null);
            removeMemberMutation.mutate(removeTarget.id);
          }}
        >
          They lose access immediately. Search Console and Google Analytics
          connections made with their Google account are disconnected.
        </ConfirmAction>
      ) : null}

      {cancelTarget ? (
        <ConfirmAction
          title={`Cancel the invitation to ${cancelTarget.email}?`}
          confirmLabel="Cancel invitation"
          onClose={() => setCancelTarget(null)}
          onConfirm={() => {
            setCancelTarget(null);
            cancelInvitationMutation.mutate(cancelTarget.id);
          }}
        >
          Their link stops working. You can invite them again any time.
        </ConfirmAction>
      ) : null}

      {transferTarget ? (
        <TransferOwnershipModal
          member={transferTarget}
          onClose={() => setTransferTarget(null)}
          onTransferred={() => {
            // The caller's own role changed too: refresh the org context that
            // gates the team and billing UI, not only the member list.
            void refreshTeam();
            void queryClient.invalidateQueries({
              queryKey: organizationContextQueryOptions().queryKey,
            });
          }}
        />
      ) : null}

      {accessTarget ? (
        <EditAccessModal
          member={accessTarget}
          onClose={() => setAccessTarget(null)}
          onSaved={() => void refreshTeam()}
        />
      ) : null}

      {isInviteOpen ? (
        <InviteTeammateModal
          onClose={() => setIsInviteOpen(false)}
          onInvited={() => void refreshTeam()}
        />
      ) : null}
    </Section>
  );
}
