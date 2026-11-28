import { Crown, FolderLock, Send, Trash2 } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/client/components/ConfirmDialog";
import { RowActionsMenu } from "@/client/components/RowActionsMenu";
import { Badge } from "@/client/components/ui/badge";
import { DropdownMenuItem } from "@/client/components/ui/dropdown-menu";
import { TableCell, TableRow } from "@/client/components/ui/table";
import { hasOrgPermission } from "@/lib/org-permissions";

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
};

function formatRole(role: string) {
  return role
    .split(",")
    .map((name) => ROLE_LABELS[name.trim()] ?? name.trim())
    .join(", ");
}

// projectIds: the projects a Member was picked for; null opens every project.
export type Member = {
  id: string;
  userId: string;
  role: string;
  projectIds: string[] | null;
  user: { name?: string | null; email: string };
};

type Invitation = {
  id: string;
  email: string;
  role?: string | null;
  projectIds: string[] | null;
  expiresAt: Date | string;
};

// Past this many, the rest of a member's projects are counted, not named.
const NAMED_PROJECTS = 3;

/** The projects a Member was picked for, under their name. */
function PickedProjects({
  projectIds,
  projectNames,
}: {
  projectIds: string[] | null;
  projectNames: Map<string, string>;
}) {
  if (!projectIds) return null;
  const names = projectIds.flatMap((id) => {
    const name = projectNames.get(id);
    return name ? [name] : [];
  });
  const hidden = names.length - NAMED_PROJECTS;
  return (
    <p className="truncate text-xs text-muted-foreground">
      {names.length === 0
        ? "No projects"
        : names.slice(0, NAMED_PROJECTS).join(", ") +
          (hidden > 0 ? ` +${hidden} more` : "")}
    </p>
  );
}

export function MemberRow({
  member,
  isSelf,
  canManageTeam,
  isOwner,
  projectNames,
  isRemoving,
  onRemove,
  onEditAccess,
  onTransferOwnership,
}: {
  member: Member;
  isSelf: boolean;
  canManageTeam: boolean;
  isOwner: boolean;
  projectNames: Map<string, string>;
  isRemoving: boolean;
  onRemove: () => void;
  onEditAccess: () => void;
  onTransferOwnership: () => void;
}) {
  const memberIsOwner = hasOrgPermission(member.role, {
    billing: ["manage"],
  });
  // Owners are protected server-side (only an owner can touch an owner; the
  // last owner can't be removed) — don't render controls that would just 403.
  const canRemove = canManageTeam && !isSelf && (!memberIsOwner || isOwner);
  // Owners can always remove, so these only ever add to the remove menu.
  const canTransferOwnership = isOwner && !isSelf && !memberIsOwner;
  const canEditAccess = canManageTeam && !isSelf && !memberIsOwner;
  const [isConfirmingRemove, setIsConfirmingRemove] = useState(false);

  return (
    <TableRow>
      <TableCell className="max-w-[280px]">
        <p className="truncate font-medium" data-ph-mask>
          {member.user.name || member.user.email}
          {isSelf ? (
            <span className="font-normal text-muted-foreground"> (you)</span>
          ) : null}
        </p>
        <p className="truncate text-xs text-muted-foreground" data-ph-mask>
          {member.user.email}
        </p>
        <PickedProjects
          projectIds={member.projectIds}
          projectNames={projectNames}
        />
      </TableCell>
      <TableCell>
        <Badge variant="secondary">{formatRole(member.role)}</Badge>
      </TableCell>
      <TableCell className="text-xs text-muted-foreground">Active</TableCell>
      <TableCell>
        {canRemove ? (
          <RowActionsMenu label={`Actions for ${member.user.email}`}>
            {canEditAccess ? (
              <DropdownMenuItem onClick={onEditAccess}>
                <FolderLock />
                Edit access
              </DropdownMenuItem>
            ) : null}
            {canTransferOwnership ? (
              <DropdownMenuItem onClick={onTransferOwnership}>
                <Crown />
                Transfer ownership
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              variant="destructive"
              disabled={isRemoving}
              onClick={() => setIsConfirmingRemove(true)}
            >
              <Trash2 />
              Remove member
            </DropdownMenuItem>
          </RowActionsMenu>
        ) : null}
        {isConfirmingRemove ? (
          <ConfirmDialog
            title={`Remove ${member.user.email} from this organization?`}
            confirmLabel="Remove member"
            destructive
            onClose={() => setIsConfirmingRemove(false)}
            onConfirm={() => {
              setIsConfirmingRemove(false);
              onRemove();
            }}
          >
            They lose access immediately. Search Console and Google Analytics
            connections made with their Google account are disconnected.
          </ConfirmDialog>
        ) : null}
      </TableCell>
    </TableRow>
  );
}

export function InvitationRow({
  invitation,
  canManageTeam,
  projectNames,
  isResending,
  isCanceling,
  onResend,
  onCancel,
}: {
  invitation: Invitation;
  canManageTeam: boolean;
  projectNames: Map<string, string>;
  isResending: boolean;
  isCanceling: boolean;
  onResend: () => void;
  onCancel: () => void;
}) {
  return (
    <TableRow>
      <TableCell className="max-w-[280px]">
        <p className="truncate font-medium" data-ph-mask>
          {invitation.email}
        </p>
        <PickedProjects
          projectIds={invitation.projectIds}
          projectNames={projectNames}
        />
      </TableCell>
      <TableCell>
        <Badge variant="secondary">
          {formatRole(invitation.role ?? "member")}
        </Badge>
      </TableCell>
      <TableCell className="text-xs text-muted-foreground">
        Invited &middot; expires{" "}
        {new Date(invitation.expiresAt).toLocaleDateString()}
      </TableCell>
      <TableCell>
        {canManageTeam ? (
          <RowActionsMenu
            label={`Actions for the invitation to ${invitation.email}`}
          >
            <DropdownMenuItem disabled={isResending} onClick={onResend}>
              <Send />
              Resend invitation
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              disabled={isCanceling}
              onClick={onCancel}
            >
              <Trash2 />
              Cancel invitation
            </DropdownMenuItem>
          </RowActionsMenu>
        ) : null}
      </TableCell>
    </TableRow>
  );
}
