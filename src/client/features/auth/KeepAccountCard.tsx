import { useMutation } from "@tanstack/react-query";
import { Btn } from "@/client/components/optic";
import { Note } from "@/client/features/settings/optic/layout";
import { SUPPORT_EMAIL } from "@/client/lib/support";
import { authClient } from "@/lib/auth-client";
import { keepAccountResultSchema } from "@/shared/account-deletion";
import { AuthPageCard } from "./AuthPage";

const supportLink = (
  <a href={`mailto:${SUPPORT_EMAIL}`} className="o-auth-link">
    {SUPPORT_EMAIL}
  </a>
);

/**
 * Shown when a sign-in is refused because the account waits to be deleted.
 * The refusal left a short-lived cookie that says whose account it is, so the
 * button sends nothing (keepAccountPlugin.ts).
 */
export function KeepAccountCard({
  description,
  onSignIn,
}: {
  description: string;
  onSignIn: () => void;
}) {
  const keep = useMutation({
    mutationFn: async () => {
      const result = await authClient.$fetch("/keep-account", {
        method: "POST",
        // Better Auth refuses a POST that isn't JSON.
        body: {},
      });
      return keepAccountResultSchema.parse(result.data).outcome;
    },
    // The card shows the error itself.
    meta: { errorToast: false },
  });

  if (keep.data === "kept") {
    return (
      <AuthPageCard
        title="We kept your account"
        helperText="It won't be deleted. Your projects and data are as you left them, and you can sign in now."
      >
        <Note>
          <p>
            <b>Some things didn&apos;t come back:</b>
          </p>
          <ul className="o-ws-bullets">
            <li>API keys. Create new ones in Settings.</li>
            <li>AI connections, such as ChatGPT or Claude. Connect again.</li>
            <li>
              Your paid plan, if you had one: it won&apos;t renew. To keep it,
              open Billing, click Manage subscription, then your plan, then
              Reactivate plan. If it has already ended, choose a plan again.
            </li>
            <li>Auto-reload. If you used it, turn it back on in Billing.</li>
            <li>
              Invitations to workspaces where you were the only member. Send
              them again.
            </li>
          </ul>
        </Note>
        <Btn variant="primary" size="lg" className="w-full" onClick={onSignIn}>
          Sign in
        </Btn>
      </AuthPageCard>
    );
  }

  if (keep.data === "signed_out") {
    return (
      <AuthPageCard
        title="Sign in once more"
        helperText="To protect your account, the button works for 10 minutes after you sign in. Sign in again, then click Keep my account."
      >
        <Btn variant="primary" size="lg" className="w-full" onClick={onSignIn}>
          Sign in
        </Btn>
        <p className="o-auth-text">Didn&apos;t work? Email {supportLink}.</p>
      </AuthPageCard>
    );
  }

  if (keep.data === "too_late") {
    return (
      <AuthPageCard
        title="We couldn't keep this account"
        helperText="The deletion is about to start or has already begun, so it can't be stopped here."
      >
        <p className="o-auth-text">
          Email {supportLink} right away and we&apos;ll tell you what can still
          be done.
        </p>
      </AuthPageCard>
    );
  }

  return (
    <AuthPageCard
      title="This account is being deleted"
      helperText={description}
    >
      {keep.isError ? (
        <p className="o-auth-error" role="alert">
          That didn&apos;t work. Please try again, or email {supportLink}.
        </p>
      ) : null}
      <Btn
        variant="primary"
        size="lg"
        className="w-full"
        pending={keep.isPending}
        onClick={() => keep.mutate()}
      >
        Keep my account
      </Btn>
      <Btn size="lg" className="w-full" onClick={onSignIn}>
        Use another account
      </Btn>
    </AuthPageCard>
  );
}
