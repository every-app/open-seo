import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { cn } from "cn";
import { btnClass } from "@/client/components/optic";
import { AuthPageCard, AuthPageShell } from "@/client/features/auth/AuthPage";
import { KeepAccountCard } from "@/client/features/auth/KeepAccountCard";
import { googleAuthErrorCopy } from "@/client/features/integrations/googleAuthErrorCopy";
import { wordmarkPreloadLinks } from "@/client/components/Wordmark";
import { pageHead } from "@/client/lib/pageHead";
import { ACCOUNT_DELETION_KEEPABLE_ERROR } from "@/shared/account-deletion";

const authErrorSearchSchema = z.object({
  error: z.string().optional(),
});

export const Route = createFileRoute("/auth-error")({
  head: () => ({
    ...pageHead("Connection error"),
    links: wordmarkPreloadLinks,
  }),
  validateSearch: authErrorSearchSchema,
  component: AuthErrorPage,
});

/**
 * Landing page for OAuth failures that can't be routed back to the page that
 * started the flow: Better Auth sign-in failures (wired via
 * `onAPIError.errorURL` in auth.ts) and Search Console / Analytics callbacks
 * whose state can't be verified (googleOAuth.ts). Link failures that can be
 * attributed to a specific flow return to the connect surface instead.
 */
function AuthErrorPage() {
  const { error } = Route.useSearch();
  const navigate = useNavigate();
  if (error === ACCOUNT_DELETION_KEEPABLE_ERROR) {
    return (
      <AuthPageShell>
        <KeepAccountCard
          description="You asked us to delete this account. It will be deleted 14 days after you asked."
          onSignIn={() => void navigate({ to: "/sign-in" })}
        />
      </AuthPageShell>
    );
  }

  const copy = googleAuthErrorCopy(error ?? "unknown");
  return (
    <AuthPageShell>
      <AuthPageCard
        title={copy.title}
        helperText={copy.description}
        footer={
          error ? <p className="o-auth-code">Code: {error}</p> : undefined
        }
      >
        <Link to="/" className={cn(btnClass("secondary", "lg"), "w-full")}>
          Back to OpenSEO
        </Link>
      </AuthPageCard>
    </AuthPageShell>
  );
}
