import { z } from "zod";
import { useState } from "react";
import { revalidateLogic } from "@tanstack/react-form";
import { Btn } from "@/client/components/optic";
import { useAppForm } from "@/client/components/form/useAppForm";
import type { ApiKeySetupProps } from "@/client/features/analytics/ApiKeyConnectionCard";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { AnalyticsSetupProblem } from "@/shared/analytics";
import { simpleAnalyticsCredentials } from "@/shared/simpleAnalytics";
import {
  connectSimpleAnalytics,
  startSimpleAnalyticsApproval,
} from "@/serverFunctions/simpleAnalytics";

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
  const [approval, setApproval] = useState<{
    ticket: string;
    code: string;
    siteDomain: string;
  } | null>(null);
  const [useKey, setUseKey] = useState(false);
  const defaultValues = { apiKey: "", siteDomain: "" };
  const form = useAppForm({
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: {
      onDynamic: useKey
        ? simpleAnalyticsCredentials
        : simpleAnalyticsCredentials.extend({ apiKey: z.string() }),
    },
    onSubmit: async ({ value }) => {
      setFormError(null);
      if (!useKey && !approval) {
        try {
          const result = await startSimpleAnalyticsApproval({
            data: { projectId, siteDomain: value.siteDomain },
          });
          setApproval({ ...result, siteDomain: value.siteDomain });
        } catch (error) {
          setFormError(getStandardErrorMessage(error));
        }
        return;
      }
      const result = await connectSimpleAnalytics({
        data: approval
          ? {
              projectId,
              siteDomain: approval.siteDomain,
              ticket: approval.ticket,
            }
          : { projectId, ...value },
      }).catch((error: unknown) => {
        setFormError(getStandardErrorMessage(error));
        return null;
      });
      if (!result) return;
      if (result.ok) {
        onConnected();
        return;
      }
      if ("pending" in result) {
        setFormError(
          "Approve access in Simple Analytics first, then try again.",
        );
        return;
      }
      setApproval(null);
      setFormError(
        problems[result.problem] ??
          "Couldn't read this website from Simple Analytics. Check the domain and try again.",
      );
    },
  });
  return (
    <form.AppForm>
      <form.Form className="o-an-form">
        {approval ? (
          <div>
            <a
              target="_blank"
              rel="noopener noreferrer"
              href={
                "https://dashboard.simpleanalytics.com/agent?code=" +
                encodeURIComponent(approval.code)
              }
            >
              Approve in Simple Analytics
            </a>
            <p>
              Match code <strong>{approval.code}</strong> and select the team
              for {approval.siteDomain}. Return here to finish within ten
              minutes.
            </p>
            <Btn
              type="button"
              onClick={() => {
                setApproval(null);
                setFormError(null);
              }}
            >
              Start over
            </Btn>
          </div>
        ) : (
          <>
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
            {useKey ? (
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
            ) : (
              <p className="o-ws-gcard-hint">
                Works on the Free plan. Approval grants team access for the
                duration you select. OpenSEO only reads reports. Reconnect when
                access expires.
              </p>
            )}
            <Btn
              type="button"
              onClick={() => {
                setUseKey(!useKey);
                setFormError(null);
              }}
            >
              {useKey ? "Use dashboard approval" : "Use a Stats API key"}
            </Btn>
          </>
        )}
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
          <form.SubmitButton>
            {approval
              ? "Finish connection"
              : useKey
                ? "Connect"
                : "Request approval"}
          </form.SubmitButton>
        </div>
      </form.Form>
    </form.AppForm>
  );
}
