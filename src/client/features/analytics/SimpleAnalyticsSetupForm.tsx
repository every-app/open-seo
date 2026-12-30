import { useState } from "react";
import { revalidateLogic } from "@tanstack/react-form";
import { useAppForm } from "@/client/components/form/useAppForm";
import type { ApiKeySetupProps } from "@/client/features/analytics/ApiKeyConnectionCard";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { AnalyticsSetupProblem } from "@/shared/analytics";
import { simpleAnalyticsCredentials } from "@/shared/simpleAnalytics";
import { connectSimpleAnalytics } from "@/serverFunctions/simpleAnalytics";

const problems: Partial<Record<AnalyticsSetupProblem, string>> = {
  [AnalyticsSetupProblem.KeyRejected]:
    "Check that the API key can read this website.",
  [AnalyticsSetupProblem.SiteNotFound]:
    "Check the website domain in Simple Analytics.",
  [AnalyticsSetupProblem.PlanRequired]: "This plan doesn't include API access.",
};

export function SimpleAnalyticsSetupForm({
  projectId,
  secondaryAction,
  onConnected,
}: ApiKeySetupProps) {
  const [formError, setFormError] = useState<string | null>(null);
  const defaultValues = { apiKey: "", siteDomain: "" };
  const form = useAppForm({
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: simpleAnalyticsCredentials },
    onSubmit: async ({ value }) => {
      setFormError(null);
      const result = await connectSimpleAnalytics({
        data: { projectId, ...value },
      }).catch((error: unknown) => {
        setFormError(getStandardErrorMessage(error));
        return null;
      });
      if (!result) return;
      if (result.ok) {
        onConnected();
        return;
      }
      setFormError(
        problems[result.problem] ??
          "Couldn't read this website from Simple Analytics. Check the domain and try again.",
      );
    },
  });
  return (
    <form.AppForm>
      <form.Form className="o-an-form">
        <form.AppField name="siteDomain">
          {(field) => (
            <field.TextField
              label="Site domain"
              placeholder="example.com"
              autoComplete="off"
              description="As it appears in your Simple Analytics site list."
            />
          )}
        </form.AppField>
        <form.AppField name="apiKey">
          {(field) => (
            <field.TextField
              label="API key"
              type="password"
              autoComplete="off"
              description="Create a key in your Simple Analytics account settings."
            />
          )}
        </form.AppField>
        <p className="o-ws-gcard-hint">
          Search estimates count referrals from Google, Bing and DuckDuckGo.
          They may include paid clicks.
        </p>
        {formError ? (
          <p role="alert" className="o-ws-hint o-ws-error">
            {formError}
          </p>
        ) : null}
        <div className="o-an-form-actions">
          {secondaryAction}
          <form.SubmitButton>Connect</form.SubmitButton>
        </div>
      </form.Form>
    </form.AppForm>
  );
}
