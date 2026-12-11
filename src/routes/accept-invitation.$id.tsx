import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { Btn, btnClass, Spinner } from "@/client/components/optic";
import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { useState } from "react";
import { AuthPageCard, AuthPageShell } from "@/client/features/auth/AuthPage";
import { Note } from "@/client/features/settings/optic/layout";
import { clearLastProjectId } from "@/client/lib/active-project";
import { captureClientEvent } from "@/client/lib/posthog";
import { authClient, signOutAndRedirect, useSession } from "@/lib/auth-client";
import { usesBetterAuthClient } from "@/lib/auth-mode";
import { wordmarkPreloadLinks } from "@/client/components/Wordmark";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/accept-invitation/$id")({
  head: () => ({
    ...pageHead("Accept invitation"),
    links: wordmarkPreloadLinks,
  }),
  beforeLoad: () => {
    if (!usesBetterAuthClient()) {
      throw notFound();
    }
  },
  component: AcceptInvitationPage,
});

function AcceptInvitationPage() {
  const { id } = Route.useParams();
  const { data: session, isPending: isSessionPending } = useSession();

  return (
    <AuthPageShell>
      {isSessionPending ? (
        <Spinner label="Loading" />
      ) : session?.user ? (
        <InvitationCard invitationId={id} userEmail={session.user.email} />
      ) : (
        <SignedOutInvitationCard invitationId={id} />
      )}
    </AuthPageShell>
  );
}

// getInvitation requires a session matching the invited email, so a
// logged-out visitor gets a generic shell — no invitation details are
// exposed pre-auth by design.
function SignedOutInvitationCard({ invitationId }: { invitationId: string }) {
  const redirect = `/accept-invitation/${invitationId}`;

  return (
    <AuthPageCard title="You&rsquo;re invited">
      <p className="o-auth-text">
        You&rsquo;ve been invited to join an organization on OpenSEO. Sign in
        with the email address that received the invitation, or create an
        account with it, to accept.
      </p>
      <div className="flex flex-col gap-2">
        <Link
          to="/sign-up"
          search={{ redirect }}
          className={cn(btnClass("secondary", "lg"), "w-full")}
        >
          Create account
        </Link>
        <Link
          to="/sign-in"
          search={{ redirect }}
          className={cn(btnClass("quiet", "lg"), "w-full")}
        >
          Sign in
        </Link>
      </div>
    </AuthPageCard>
  );
}

function InvitationCard({
  invitationId,
  userEmail,
}: {
  invitationId: string;
  userEmail: string;
}) {
  const [pendingAction, setPendingAction] = useState<
    "accept" | "decline" | null
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [declined, setDeclined] = useState(false);

  const invitationQuery = useQuery({
    queryKey: ["invitation", invitationId],
    queryFn: async () => {
      const result = await authClient.organization.getInvitation({
        query: { id: invitationId },
      });
      if (result.error) {
        throw new Error(result.error.message || "Invitation not found");
      }
      return result.data;
    },
    retry: false,
  });

  async function handleAccept() {
    setActionError(null);
    setPendingAction("accept");
    try {
      const accepted = await authClient.organization.acceptInvitation({
        invitationId,
      });
      if (accepted.error) {
        setActionError(
          accepted.error.message || "We couldn't accept the invitation.",
        );
        setPendingAction(null);
        return;
      }

      // Accepting updates the session row but not the session cookie cache;
      // setActive refreshes the cookie so the app opens in the joined org
      // immediately instead of after the cache expires. The invitation is
      // already accepted here, so a failed refresh must not report otherwise.
      await authClient.organization
        .setActive({
          organizationId: accepted.data.invitation.organizationId,
        })
        .catch(() => undefined);
      captureClientEvent("team:invitation_accept");
      // Full navigation: every cached query in this tab, and the remembered
      // project, belong to the old workspace.
      clearLastProjectId();
      window.location.assign("/");
    } catch {
      setActionError("We couldn't accept the invitation. Please try again.");
      setPendingAction(null);
    }
  }

  async function handleDecline() {
    setActionError(null);
    setPendingAction("decline");
    try {
      const result = await authClient.organization.rejectInvitation({
        invitationId,
      });
      if (result.error) {
        setActionError(
          result.error.message || "We couldn't decline the invitation.",
        );
        setPendingAction(null);
        return;
      }
      captureClientEvent("team:invitation_decline");
      setDeclined(true);
    } catch {
      setActionError("We couldn't decline the invitation. Please try again.");
      setPendingAction(null);
    }
  }

  if (invitationQuery.isPending) {
    return (
      <AuthPageCard title="Checking invitation...">
        <div className="flex justify-center py-4">
          <Spinner label="Loading" />
        </div>
      </AuthPageCard>
    );
  }

  if (invitationQuery.isError) {
    return (
      <AuthPageCard title="Invitation unavailable">
        <p className="o-auth-text">
          This invitation may have expired, been canceled, or belong to a
          different email address. You&rsquo;re signed in as{" "}
          <b data-ph-mask>{userEmail}</b>.
        </p>
        <p className="o-auth-text">
          If the invitation was sent to another address, sign out and sign back
          in with that email. Otherwise ask your teammate to send a new invite.
        </p>
        <div className="flex flex-col gap-2">
          <Btn
            size="lg"
            className="w-full"
            onClick={() => {
              // Signs out, then lands on sign-in with a redirect back to this
              // invitation (staying signed in would bounce straight back here).
              signOutAndRedirect();
            }}
          >
            Use a different account
          </Btn>
          <Link to="/" className={cn(btnClass("quiet", "lg"), "w-full")}>
            Go to dashboard
          </Link>
        </div>
      </AuthPageCard>
    );
  }

  if (declined) {
    return (
      <AuthPageCard title="Invitation declined">
        <p className="o-auth-text">
          You declined the invitation to join{" "}
          <b>{invitationQuery.data.organizationName}</b>.
        </p>
        <Link to="/" className={cn(btnClass("quiet", "lg"), "w-full")}>
          Go to dashboard
        </Link>
      </AuthPageCard>
    );
  }

  return (
    <AuthPageCard title="Join organization">
      <p className="o-auth-text">
        <b data-ph-mask>{invitationQuery.data.inviterEmail}</b> invited you to
        join <b>{invitationQuery.data.organizationName}</b> on OpenSEO.
      </p>
      {actionError ? <Note tone="bad">{actionError}</Note> : null}
      <div className="flex flex-col gap-2">
        <Btn
          size="lg"
          className="w-full"
          pending={pendingAction === "accept"}
          disabled={pendingAction !== null}
          onClick={() => void handleAccept()}
        >
          {pendingAction === "accept" ? "Joining..." : "Accept invitation"}
        </Btn>
        <Btn
          variant="quiet"
          size="lg"
          className="w-full"
          pending={pendingAction === "decline"}
          disabled={pendingAction !== null}
          onClick={() => void handleDecline()}
        >
          {pendingAction === "decline" ? "Declining..." : "Decline"}
        </Btn>
      </div>
    </AuthPageCard>
  );
}
