import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn } from "@/client/components/optic";
import {
  AuthPageCard,
  AuthMethodChooser,
  TermsAgreementNotice,
  authRedirectSearchSchema,
  useAuthPageState,
} from "@/client/features/auth/AuthPage";
import { signUpStatusQueryOptions } from "@/client/features/auth/signUpStatus";
import { useSocialAuth } from "@/client/features/auth/useSocialAuth";
import { getFormError } from "@/client/lib/forms";
import { captureClientEvent } from "@/client/lib/posthog";
import { authClient } from "@/lib/auth-client";
import { canSendAccountEmailClient } from "@/lib/auth-mode";
import {
  getSignInSearch,
  getVerifyEmailSearch,
  toAuthCallbackURL,
} from "@/lib/auth-redirect";
import { asksForChatGptSignIn } from "@/shared/chatgpt-sign-in";
import { z } from "zod";
import { pageHead } from "@/client/lib/pageHead";

const signInSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});

const CHATGPT_AUTO_STARTED_KEY = "chatgpt-sign-in-auto-started";

export const Route = createFileRoute("/_auth/sign-in")({
  head: () => pageHead("Sign in"),
  validateSearch: authRedirectSearchSchema,
  component: SignInPage,
});

function SignInPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const {
    redirectTo,
    oauthQuery,
    isHostedMode,
    isBetterAuthMode,
    chatGptEnabled,
  } = useAuthPageState(search.redirect);
  const [showEmailForm, setShowEmailForm] = useState(false);
  // The standalone Docker edition has accounts but no Google sign-in (and an
  // emailed password reset only with an SMTP server): go straight to the
  // email form. Accounts come from invitations, and a fresh installation has
  // nobody to sign in, so its first visitor is sent to create the admin
  // account instead.
  const emailOnly = isBetterAuthMode && !isHostedMode;
  const emailFormVisible = showEmailForm || emailOnly;
  const google = useSocialAuth("google", { redirectTo });
  const chatGpt = useSocialAuth("chatgpt", { redirectTo });
  // Someone who chose "Continue with ChatGPT" in ChatGPT's connect window has
  // already picked how to sign in, so start it without another click. Once
  // per connection: coming back here (the browser's back button) shows the
  // buttons, so nobody is trapped bouncing to ChatGPT.
  useEffect(() => {
    if (!chatGptEnabled || !asksForChatGptSignIn(redirectTo)) return;
    try {
      if (sessionStorage.getItem(CHATGPT_AUTO_STARTED_KEY) === redirectTo) {
        return;
      }
      sessionStorage.setItem(CHATGPT_AUTO_STARTED_KEY, redirectTo);
    } catch {
      // Without sessionStorage nothing stops the bounce, so leave the click.
      return;
    }
    void chatGpt.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- start is a new function each render
  }, [chatGptEnabled, redirectTo]);
  const signUpStatus = useQuery({
    ...signUpStatusQueryOptions(),
    enabled: emailOnly,
  });
  const firstAccount = signUpStatus.data?.firstAccount === true;
  useEffect(() => {
    if (!firstAccount) return;
    void navigate({
      to: "/sign-up",
      search: getSignInSearch(redirectTo),
      replace: true,
    });
  }, [firstAccount, navigate, redirectTo]);

  const form = useAppForm({
    defaultValues: {
      email: "",
      password: "",
    },
    validators: {
      onSubmit: signInSchema,
    },
    onSubmit: async ({ formApi, value }) => {
      try {
        const email = value.email.trim();
        captureClientEvent("auth:sign_in_submit", {
          redirect_to: redirectTo,
        });

        const result = await authClient.signIn.email({
          email,
          password: value.password,
          callbackURL: toAuthCallbackURL(redirectTo),
          ...(oauthQuery ? { oauth_query: oauthQuery } : {}),
        });

        if (!result.error) {
          captureClientEvent("auth:sign_in_success", {
            redirect_to: redirectTo,
          });
          return;
        }

        if (result.error.status === 403) {
          captureClientEvent("auth:sign_in_block_unverified", {
            redirect_to: redirectTo,
          });
          // Email not verified yet: send them to the verification page (which
          // shows "check your inbox" + resend) instead of leaving them on a
          // sign-in form that will keep rejecting them.
          void navigate({
            to: "/verify-email",
            search: getVerifyEmailSearch(email, redirectTo),
          });
          return;
        }

        formApi.setErrorMap({
          onSubmit: {
            form: result.error.message || "We couldn't sign you in.",
            fields: {},
          },
        });
      } catch {
        formApi.setErrorMap({
          onSubmit: {
            form: "Unable to sign in right now. Please try again.",
            fields: {},
          },
        });
      }
    },
  });

  return (
    <AuthPageCard
      title="Sign in"
      footer={
        emailOnly ? (
          canSendAccountEmailClient() ? (
            <div className="flex w-full flex-col gap-2">
              <p>Need an account? Ask an administrator for an invitation.</p>
              <Link
                to="/forgot-password"
                search={getSignInSearch(redirectTo)}
                className="o-auth-link"
              >
                Forgot password?
              </Link>
            </div>
          ) : (
            <p>
              Need an account? Ask an administrator for an invitation. Forgot
              your password? Ask your server administrator to reset it.
            </p>
          )
        ) : isHostedMode ? (
          <div
            className={showEmailForm ? "flex w-full justify-between" : "w-full"}
          >
            {showEmailForm ? (
              <Link
                to="/forgot-password"
                search={getSignInSearch(redirectTo)}
                className="o-auth-link"
              >
                Forgot password?
              </Link>
            ) : null}
            {showEmailForm ? (
              <Link
                to="/sign-up"
                search={getSignInSearch(redirectTo)}
                className="o-auth-link"
              >
                Create account
              </Link>
            ) : (
              // Mirrors sign-up's "Already have an account? Sign in".
              <span>
                New to OpenSEO?{" "}
                <Link
                  to="/sign-up"
                  search={getSignInSearch(redirectTo)}
                  className="o-auth-link"
                >
                  Create an account
                </Link>
              </span>
            )}
          </div>
        ) : null
      }
    >
      {!emailFormVisible ? (
        <>
          <AuthMethodChooser
            googleLabel="Continue with Google"
            disabled={!isHostedMode}
            google={google}
            chatGpt={chatGptEnabled ? chatGpt : undefined}
            onContinueWithEmail={() => {
              setShowEmailForm(true);
              google.clearError();
              chatGpt.clearError();
            }}
          />
          {isHostedMode ? (
            <TermsAgreementNotice
              action={
                chatGptEnabled
                  ? "By continuing with Google or ChatGPT"
                  : "By continuing with Google"
              }
            />
          ) : null}
          {(google.error ?? chatGpt.error) ? (
            <p className="o-auth-error">{google.error ?? chatGpt.error}</p>
          ) : null}
        </>
      ) : (
        <form.AppForm>
          <form.Form className="space-y-4">
            <form.AppField name="email">
              {(field) => (
                <field.TextField
                  label="Email address"
                  hideLabel
                  type="email"
                  placeholder="Email address..."
                  autoComplete="email"
                  required
                />
              )}
            </form.AppField>
            <form.AppField name="password">
              {(field) => (
                <field.TextField
                  label="Password"
                  hideLabel
                  type="password"
                  placeholder="Password..."
                  autoComplete="current-password"
                  required
                />
              )}
            </form.AppField>

            <form.Subscribe
              selector={(state) => ({
                submitError: state.errorMap.onSubmit,
                isSubmitting: state.isSubmitting,
              })}
            >
              {({ submitError, isSubmitting }) => {
                const errorMessage = getFormError(submitError);
                return (
                  <>
                    {errorMessage ? (
                      <p className="o-auth-error">{errorMessage}</p>
                    ) : null}
                    <Btn
                      type="submit"
                      size="lg"
                      className="w-full"
                      pending={isSubmitting}
                    >
                      {isSubmitting ? "Signing in..." : "Sign in"}
                    </Btn>
                  </>
                );
              }}
            </form.Subscribe>
          </form.Form>
        </form.AppForm>
      )}
    </AuthPageCard>
  );
}
