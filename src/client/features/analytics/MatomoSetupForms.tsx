import { useState, type ReactNode } from "react";
import { revalidateLogic } from "@tanstack/react-form";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { AnalyticsSetupProblem } from "@/shared/analytics";
import { connectMatomo, listMatomoSites } from "@/serverFunctions/matomo";

// Matomo setup in two steps: the instance's address and a token, then the
// site that token can view.

const credentialsSchema = z.object({
  host: z.string().trim().min(1, "Enter your Matomo address."),
  tokenAuth: z
    .string()
    .trim()
    .regex(/^[\x21-\x7e]{16,500}$/, "Paste a Matomo auth token."),
});

const PROBLEM_COPY: Record<AnalyticsSetupProblem, string> = {
  [AnalyticsSetupProblem.HostRejected]:
    "OpenSEO can't reach that address. Use your Matomo's public https address.",
  [AnalyticsSetupProblem.SelfHostedUnavailable]:
    "This OpenSEO install can't reach that Matomo. Its operator can allow it with MATOMO_HOST.",
  [AnalyticsSetupProblem.KeyRejected]: "Matomo rejected this token.",
  [AnalyticsSetupProblem.PlanRequired]:
    "This Matomo plan doesn't include API access.",
  [AnalyticsSetupProblem.SiteNotFound]: "This token can't view that site.",
  [AnalyticsSetupProblem.Unreachable]:
    "Couldn't reach Matomo. Check the address and try again.",
};

export type MatomoLookup = {
  host: string;
  tokenAuth: string;
  sites: { idsite: string; name: string; main_url?: string | null }[];
};

export function MatomoCredentialsForm({
  projectId,
  onFound,
  secondaryAction,
}: {
  projectId: string;
  onFound: (lookup: MatomoLookup) => void;
  secondaryAction?: ReactNode;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const form = useAppForm({
    defaultValues: { host: "", tokenAuth: "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: credentialsSchema },
    onSubmit: async ({ value }) => {
      setFormError(null);
      const credentials = {
        host: value.host.trim(),
        tokenAuth: value.tokenAuth.trim(),
      };
      const result = await listMatomoSites({
        data: { projectId, ...credentials },
      }).catch((error: unknown) => {
        setFormError(getStandardErrorMessage(error));
        return null;
      });
      if (!result) return;
      if (result.ok) {
        onFound({
          host: result.host,
          tokenAuth: credentials.tokenAuth,
          sites: result.sites,
        });
        return;
      }
      const message = PROBLEM_COPY[result.problem];
      if (result.problem === AnalyticsSetupProblem.HostRejected)
        form.setErrorMap({ onSubmit: { fields: { host: message } } });
      else if (result.problem === AnalyticsSetupProblem.KeyRejected)
        form.setErrorMap({ onSubmit: { fields: { tokenAuth: message } } });
      else setFormError(message);
    },
  });

  return (
    <form.AppForm>
      <form.Form className="o-an-form">
        <form.AppField name="host">
          {(field) => (
            <field.TextField
              label="Matomo address"
              placeholder="https://matomo.example.com"
              inputMode="url"
              autoComplete="off"
            />
          )}
        </form.AppField>
        <form.AppField name="tokenAuth">
          {(field) => (
            <field.TextField
              label="Auth token"
              type="password"
              autoComplete="off"
              description="Create one in Matomo under Personal, Security, Auth tokens, as a user with view access to the site."
            />
          )}
        </form.AppField>
        {formError ? (
          <p role="alert" className="o-ws-hint o-ws-error">
            {formError}
          </p>
        ) : null}
        <div className="o-an-form-actions">
          {secondaryAction}
          <form.SubmitButton>Find sites</form.SubmitButton>
        </div>
      </form.Form>
    </form.AppForm>
  );
}

export function MatomoSitePicker({
  projectId,
  lookup,
  onBack,
  onConnected,
}: {
  projectId: string;
  lookup: MatomoLookup;
  onBack: () => void;
  onConnected: () => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const items = lookup.sites.map((site) => ({
    value: site.idsite,
    label: site.main_url ? `${site.name} (${site.main_url})` : site.name,
  }));
  const form = useAppForm({
    defaultValues: { siteId: items[0]?.value ?? "" },
    onSubmit: async ({ value }) => {
      setFormError(null);
      const result = await connectMatomo({
        data: {
          projectId,
          host: lookup.host,
          tokenAuth: lookup.tokenAuth,
          siteId: value.siteId,
          // Used only when Matomo's own time zone for the site isn't usable.
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      }).catch((error: unknown) => {
        setFormError(getStandardErrorMessage(error));
        return null;
      });
      if (!result) return;
      if (result.ok) onConnected();
      else setFormError(PROBLEM_COPY[result.problem]);
    },
  });

  if (items.length === 0) {
    return (
      <>
        <p className="o-ws-gcard-desc">
          This token can&rsquo;t view any Matomo sites.
        </p>
        <div className="o-an-form-actions">
          <Btn onClick={onBack}>Back</Btn>
        </div>
      </>
    );
  }
  return (
    <form.AppForm>
      <form.Form className="o-an-form">
        <form.AppField name="siteId">
          {(field) => <field.SelectField label="Matomo site" items={items} />}
        </form.AppField>
        {formError ? (
          <p role="alert" className="o-ws-hint o-ws-error">
            {formError}
          </p>
        ) : null}
        <div className="o-an-form-actions">
          <Btn variant="quiet" onClick={onBack}>
            Back
          </Btn>
          <form.SubmitButton>Connect</form.SubmitButton>
        </div>
      </form.Form>
    </form.AppForm>
  );
}
