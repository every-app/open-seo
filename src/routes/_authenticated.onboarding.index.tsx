import { useEffect } from "react";
import { useMutation } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { PlanPageAccountMenu } from "@/client/features/billing/PlanPageAccountMenu";
import { PostSignupOnboarding } from "@/client/features/onboarding/PostSignupOnboarding";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import {
  ONBOARDING_STEPS,
  ONBOARDING_LAST_STEP,
  onboardingAnswersQueryOptions,
} from "@/client/features/onboarding/onboardingModel";
import { captureClientEvent } from "@/client/lib/posthog";
import { queryClient } from "@/client/tanstack-db";
import { useSession } from "@/lib/auth-client";
import { normalizeAuthRedirect } from "@/lib/auth-redirect";
import { saveOnboardingAnswers } from "@/serverFunctions/onboarding";
import { pageHead } from "@/client/lib/pageHead";

const clampStep = (step: number) =>
  Math.min(Math.max(0, Math.trunc(step)), ONBOARDING_LAST_STEP);

export const Route = createFileRoute("/_authenticated/onboarding/")({
  head: () => pageHead("Get started"),
  // The app renders inside ClientOnly, and this guard reads account-scoped data
  // through a module-scoped query client. Keep it out of server requests so one
  // worker isolate cannot reuse another account's cached onboarding state.
  ssr: false,
  // Step lives in the URL so it survives refresh and works with back/forward.
  // `domain` arrives from sign-up when the visitor checked a site with the
  // marketing site's free keyword tool. `redirect` is the app page the user
  // asked for before useOnboardingRedirect sent them here.
  validateSearch: (
    search: Record<string, unknown>,
  ): { step: number; domain?: string; redirect?: string } => {
    const raw = Number(search.step);
    return {
      step: Number.isFinite(raw) ? clampStep(raw) : 0,
      domain: typeof search.domain === "string" ? search.domain : undefined,
      redirect:
        typeof search.redirect === "string"
          ? normalizeAuthRedirect(search.redirect)
          : undefined,
    };
  },
  beforeLoad: async ({ search, location }) => {
    const data = await queryClient.ensureQueryData(
      onboardingAnswersQueryOptions(),
    );
    // OAuth can finish in another tab. A reload of this visit should still
    // show the first task, while a fresh visit goes home as usual.
    const resumingAgentStep =
      search.step === ONBOARDING_LAST_STEP &&
      "onboardingAgentVisit" in location.state &&
      location.state.onboardingAgentVisit === true;
    if (data.readOnly || (data.completedAt && !resumingAgentStep)) {
      throw redirect({ to: "/", replace: true });
    }
  },
  component: OnboardingPage,
});

function OnboardingPage() {
  const { data: session } = useSession();
  const navigate = useNavigate();
  const { step, domain, redirect: returnTo } = Route.useSearch();

  const saveMutation = useMutation({
    mutationFn: async () => {
      await saveOnboardingAnswers({ data: { completed: true } });
      // Refresh the route guard's inactive query before leaving the wizard.
      await queryClient.invalidateQueries(
        { queryKey: ["onboardingAnswers"], refetchType: "all" },
        { throwOnError: true },
      );
    },
  });

  // Pageviews drop the query string, `?step=` included, so each step reports
  // itself.
  useEffect(() => {
    // The dashboard exit replaces this history entry, clearing the marker.
    if (step === ONBOARDING_LAST_STEP) {
      window.history.replaceState(
        { ...window.history.state, onboardingAgentVisit: true },
        "",
      );
    }
    captureClientEvent("onboarding:step_viewed", {
      step,
      step_name: ONBOARDING_STEPS[step],
    });
  }, [step]);

  const goToStep = (next: number) =>
    void navigate({
      to: "/onboarding",
      search: { step: clampStep(next), domain, redirect: returnTo },
    });

  const handleNext = () => goToStep(step + 1);

  const handleSkip = () => {
    captureClientEvent("onboarding:step_skipped", {
      step,
      step_name: ONBOARDING_STEPS[step],
    });
    goToStep(step + 1);
  };

  const handleFinish = async () => {
    if (saveMutation.isPending) return;
    try {
      if (!saveMutation.isSuccess) await saveMutation.mutateAsync();
    } catch {
      // Keep the user here to retry; an unsaved completion would redirect back.
      return;
    }
    // Visitors who signed up from the free keyword check came to see the rest
    // of its results, so land them on the saved website's keywords ranking
    // #4-20 instead of the dashboard.
    if (domain) {
      const [project] = await queryClient
        .fetchQuery(projectsQueryOptions())
        .catch(() => []);
      if (project?.domain) {
        void navigate({
          to: "/p/$projectId/domain",
          params: { projectId: project.id },
          search: {
            domain: project.domain,
            minRank: 4,
            maxRank: 20,
            sort: "volume",
          },
          replace: true,
        });
        return;
      }
    }
    void navigate({ href: returnTo ?? "/", replace: true });
  };

  return (
    <PostSignupOnboarding
      step={step}
      onNext={handleNext}
      onBack={() => goToStep(step - 1)}
      onStepChange={goToStep}
      onSkip={handleSkip}
      onConnected={() => {
        if (saveMutation.isIdle) saveMutation.mutate();
      }}
      onFinish={handleFinish}
      suggestedDomain={domain}
      isSaving={saveMutation.isPending}
      isComplete={saveMutation.isSuccess}
      accountMenu={<PlanPageAccountMenu email={session?.user?.email} />}
    />
  );
}
