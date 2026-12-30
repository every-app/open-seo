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
import { DeleteAccountAlert } from "./DeleteAccountAlert";
import { Note, Row, Section } from "./optic/layout";

const DAY_MS = 24 * 60 * 60 * 1000;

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
    ...(charge.pastDue
      ? ["end its unpaid plan now", "stop retrying the payment"]
      : charge.renews
        ? ["cancel its paid plan"]
        : []),
    ...(charge.autoReload ? ["turn off auto-reload"] : []),
  ];
  return `“${charge.organizationName}”: we'll ${new Intl.ListFormat("en").format(stops)}.`;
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
  const [step, setStep] = useState<"alert" | "confirm" | null>(null);
  const { data: session } = useSession();
  const email = session?.user.email ?? "";
  const close = () => setStep(null);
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
          onClick={() => setStep("alert")}
        >
          Delete account
        </Btn>
      </Row>

      {step && status ? (
        status.blockers.length > 0 ? (
          <BlockedDialog status={status} onClose={close} />
        ) : step === "alert" ? (
          <DeleteAccountAlert
            email={email}
            projects={status.projects}
            deletionDate={formatDeletionDate(
              new Date(
                Date.now() + status.deletionDelayDays * DAY_MS,
              ).toISOString(),
            )}
            onClose={close}
            onContinue={() => setStep("confirm")}
          />
        ) : !status.signedInRecently ? (
          <ConfirmAction
            title="Sign in again to delete your account"
            confirmLabel="Sign out"
            onClose={close}
            onConfirm={() => signOutAndRedirect()}
          >
            <p>
              We need to check it&apos;s really you before we delete your entire
              account and all its projects.
            </p>
            <p>
              Sign out, sign back in, then click Delete account on this page
              again within 15 minutes.
            </p>
          </ConfirmAction>
        ) : (
          <DeleteAccountDialog status={status} email={email} onClose={close} />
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
  email,
  onClose,
}: {
  status: Status;
  email: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();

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
              A canceled plan doesn&apos;t renew, and you keep the credits you
              paid for until the deletion date.
            </p>
          </Note>
        ) : null
      }
    >
      You&apos;ll be signed out now, and any paid plan and auto-reload on the
      workspaces deleted with your account are canceled.{" "}
      {status.canKeepAccount
        ? "To undo this before the deletion date, sign in and click Keep my account."
        : "This can't be undone after the deletion date."}
    </ConfirmAction>
  );
}
