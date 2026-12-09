import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { revalidateLogic } from "@tanstack/react-form";
import { cn } from "cn";
import { ArrowRightIcon, CaretDownIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { btnClass, Spinner } from "@/client/components/optic";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/client/components/ui/collapsible";
import { OnboardingWait } from "@/client/features/onboarding/OnboardingWait";
import { WizardFooter } from "@/client/features/onboarding/WizardFooter";
import { LoadError } from "@/client/features/settings/optic/layout";
import { ProjectMarketFields } from "@/client/features/projects/ProjectMarketFields";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import type { ProjectSummary } from "@/client/features/projects/types";
import {
  getErrorCode,
  getStandardErrorMessage,
} from "@/client/lib/error-messages";
import { captureClientEvent } from "@/client/lib/posthog";
import { saveOnboardingWebsite } from "@/serverFunctions/projects";

/**
 * First onboarding step: save the website and country on the user's first
 * project. Saving a new website starts its first site audit in the background,
 * so the dashboard has results by the time the user reaches it.
 */
export function WebsiteOnboardingStep({
  onNext,
  onSkip,
  suggestedDomain,
}: {
  onNext: () => void;
  onSkip: () => void;
  suggestedDomain?: string;
}) {
  const projectsQuery = useQuery(projectsQueryOptions());
  const project = projectsQuery.data?.[0];

  return (
    <div>
      <div className="mb-8">
        <h1 className="o-ob-title">What’s your website?</h1>
        <p className="o-ob-lede">We’ll start a site audit for you.</p>
      </div>
      {project ? (
        <WebsiteForm
          key={project.id}
          project={project}
          suggestedDomain={suggestedDomain}
          onNext={onNext}
          onSkip={onSkip}
        />
      ) : projectsQuery.isError ? (
        <LoadError
          error={projectsQuery.error}
          fallback="Couldn't load your project."
          onRetry={() => void projectsQuery.refetch()}
          retrying={projectsQuery.isFetching}
        />
      ) : (
        <OnboardingWait />
      )}
    </div>
  );
}

const websiteSchema = z.object({
  domain: z.string().trim(),
  market: z.object({ locationCode: z.number(), languageCode: z.string() }),
});

function WebsiteForm({
  project,
  suggestedDomain,
  onNext,
  onSkip,
}: {
  project: ProjectSummary;
  suggestedDomain?: string;
  onNext: () => void;
  onSkip: () => void;
}) {
  const queryClient = useQueryClient();
  const saveMutation = useMutation({
    mutationFn: (values: z.infer<typeof websiteSchema>) =>
      saveOnboardingWebsite({
        data: {
          projectId: project.id,
          domain: values.domain.trim(),
          ...values.market,
        },
      }),
    // The form shows the domain error inline and toasts the rest itself.
    meta: { errorToast: false },
    onSuccess: (saved) => {
      // Move on without refetching: the save returned the project as stored.
      queryClient.setQueryData(projectsQueryOptions().queryKey, (projects) =>
        projects?.map((p) => (p.id === saved.id ? saved : p)),
      );
      captureClientEvent("onboarding:website_saved");
      onNext();
    },
  });

  const form = useAppForm({
    defaultValues: {
      domain: project.domain ?? suggestedDomain ?? "",
      // New projects default to the United States.
      market: {
        locationCode: project.locationCode,
        languageCode: project.languageCode,
      },
    },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: websiteSchema },
    onSubmit: async ({ value, formApi }) => {
      if (!value.domain.trim()) {
        onSkip();
        return;
      }
      try {
        await saveMutation.mutateAsync(value);
      } catch (error) {
        const errorCode = getErrorCode(error);
        captureClientEvent("onboarding:website_save_failed", {
          error_code: errorCode ?? "UNKNOWN",
        });
        if (errorCode === "VALIDATION_ERROR")
          formApi.setErrorMap({
            onSubmit: {
              fields: { domain: "Enter a valid domain, like acme.com." },
            },
          });
        else toast.error(getStandardErrorMessage(error));
      }
    },
  });

  return (
    <form.AppForm>
      <form.Form className="flex flex-col gap-4">
        <form.AppField name="domain">
          {(field) => (
            <field.TextField
              label="Website"
              hideLabel
              placeholder="example.com"
              maxLength={255}
            />
          )}
        </form.AppField>
        <Collapsible>
          <CollapsibleTrigger className="o-ob-disclosure">
            <CaretDownIcon aria-hidden />
            Choose default country &amp; language
          </CollapsibleTrigger>
          <CollapsibleContent keepMounted className="pt-4">
            <form.Field name="market">
              {(field) => (
                <ProjectMarketFields
                  value={field.state.value}
                  onChange={field.handleChange}
                />
              )}
            </form.Field>
          </CollapsibleContent>
        </Collapsible>
        <WizardFooter
          className="o-ob-foot-tight"
          onSkip={onSkip}
          skipLabel="Skip for now"
          continueAction={
            // Enabled while empty: submitting without a website skips this step.
            <form.Subscribe selector={(state) => state.isSubmitting}>
              {(submitting) => (
                <button
                  type="submit"
                  className={cn(btnClass("primary"), "relative")}
                  disabled={submitting}
                  aria-busy={submitting || undefined}
                >
                  {/* Hidden, not removed, so the button keeps its width. */}
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5",
                      submitting && "invisible",
                    )}
                  >
                    Save and continue <ArrowRightIcon aria-hidden />
                  </span>
                  {submitting ? (
                    <span className="absolute inset-0 flex items-center justify-center">
                      <Spinner size="xs" />
                    </span>
                  ) : null}
                </button>
              )}
            </form.Subscribe>
          }
        />
      </form.Form>
    </form.AppForm>
  );
}
