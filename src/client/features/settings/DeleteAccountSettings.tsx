import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import { signOutAndRedirect, useSession } from "@/lib/auth-client";
import {
  getAccountDeletionStatus,
  requestAccountDeletion,
} from "@/serverFunctions/account-deletion";
import { formatDeletionDate } from "@/shared/account-deletion";
import { Btn, ConfirmAction, GlassDialog } from "@/client/components/optic";
import { Note, Row, Section } from "./optic/layout";

type Status = Awaited<ReturnType<typeof getAccountDeletionStatus>>;

function blockerText(blocker: Status["blockers"][number]) {
  const others =
    blocker.otherMemberCount === 1
      ? "1 other member"
      : `${blocker.otherMemberCount} other members`;
  return `You own “${blocker.organizationName}”, which has ${others}. Deleting your account would leave them without an owner. Remove them in Organization settings, or email support@openseo.so to hand the workspace to one of them.`;
}

function billingText(charge: Status["billingToStop"][number]) {
  const stops = [
    charge.renewingPlan ? "cancel its paid plan" : null,
    charge.autoReload ? "turn off auto-reload" : null,
  ]
    .filter(Boolean)
    .join(" and ");
  return `“${charge.organizationName}”: we'll ${stops}.`;
}

function deletionErrorMessage(error: unknown) {
  switch (getErrorCode(error)) {
    case "FORBIDDEN":
      return "For your security, sign out and sign back in, then try again.";
    case "VALIDATION_ERROR":
      return "Your account can't be deleted yet. Click Delete account again to see why.";
    case "CONFLICT":
      return "Your account is already scheduled for deletion.";
    default:
      return getStandardErrorMessage(error);
  }
}

export function DeleteAccountSettings() {
  const [open, setOpen] = useState(false);
  const statusQuery = useQuery({
    queryKey: ["accountDeletionStatus"],
    queryFn: () => getAccountDeletionStatus(),
    // The fresh sign-in window runs out while the page sits open.
    staleTime: 0,
  });
  const status = statusQuery.data;

  return (
    <Section title="Delete account">
      <Row
        label="Delete your account"
        description={`Permanently delete your account, and every workspace where you are the only member, with all its projects and data. You are signed out right away and the deletion happens ${status ? `${status.deletionDelayDays} days` : "two weeks"} later.`}
      >
        <Btn
          variant="danger"
          size="sm"
          disabled={!status}
          onClick={() => setOpen(true)}
        >
          Delete account
        </Btn>
      </Row>

      {open && status ? (
        status.blockers.length > 0 ? (
          <BlockedDialog status={status} onClose={() => setOpen(false)} />
        ) : !status.signedInRecently ? (
          <ConfirmAction
            tone="default"
            title="Sign in again to continue"
            confirmLabel="Sign out"
            onClose={() => setOpen(false)}
            onConfirm={() => signOutAndRedirect()}
          >
            For your security, sign out and sign back in before deleting your
            account.
          </ConfirmAction>
        ) : (
          <DeleteAccountDialog status={status} onClose={() => setOpen(false)} />
        )
      ) : null}
    </Section>
  );
}

function BlockedDialog({
  status,
  onClose,
}: {
  status: Status;
  onClose: () => void;
}) {
  return (
    <GlassDialog
      title="You can't delete your account yet"
      onClose={onClose}
      description={
        <ul>
          {status.blockers.map((blocker) => (
            <li key={blocker.organizationName}>{blockerText(blocker)}</li>
          ))}
        </ul>
      }
    >
      <div className="o-dialog-actions">
        <Btn onClick={onClose}>Close</Btn>
      </div>
    </GlassDialog>
  );
}

function DeleteAccountDialog({
  status,
  onClose,
}: {
  status: Status;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const email = session?.user.email ?? "";

  const mutation = useMutation({
    mutationFn: (confirmEmail: string) =>
      requestAccountDeletion({ data: { confirmEmail } }),
    onSuccess: ({ deleteAfter }) => {
      toast.success(
        `Your account will be deleted on ${formatDeletionDate(deleteAfter)}.`,
      );
      signOutAndRedirect();
    },
    onError: (error) => {
      toast.error(deletionErrorMessage(error));
      // A blocker or an expired sign-in found by the server: reopening the
      // dialog shows the explanation.
      void queryClient.invalidateQueries({
        queryKey: ["accountDeletionStatus"],
      });
      onClose();
    },
  });

  return (
    <ConfirmAction
      title="Delete your account?"
      confirmLabel="Delete account"
      pending={mutation.isPending}
      typeToConfirm={email}
      typeLabel="Type your email to confirm"
      onClose={onClose}
      onConfirm={(typed) => mutation.mutate(typed)}
      extra={
        status.billingToStop.length > 0 ? (
          <Note tone="warn">
            <p>
              <b>Deleting your account stops billing.</b>
            </p>
            <ul className="o-ws-bullets">
              {status.billingToStop.map((charge) => (
                <li key={charge.organizationName}>{billingText(charge)}</li>
              ))}
            </ul>
            <p>
              A canceled plan doesn&apos;t renew, and you keep its credits until
              the deletion date.
            </p>
          </Note>
        ) : null
      }
    >
      You&apos;ll be signed out now, and any paid plan and auto-reload on the
      workspaces deleted with your account are canceled. This can&apos;t be
      undone after the deletion date.
    </ConfirmAction>
  );
}
