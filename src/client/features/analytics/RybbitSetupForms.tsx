import { useState, type ReactNode } from "react";
import { revalidateLogic } from "@tanstack/react-form";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { AnalyticsSetupProblem, RYBBIT_CLOUD_HOST } from "@/shared/analytics";
import { connectRybbit, listRybbitSites } from "@/serverFunctions/rybbit";

// Rybbit setup in two steps: Cloud or a self-hosted address and an API key,
// then the site that key can view.

enum Location {
  Cloud = "cloud",
  SelfHosted = "self_hosted",
}

const LOCATIONS = [
  { value: Location.Cloud, label: "Rybbit Cloud" },
  { value: Location.SelfHosted, label: "Self-hosted" },
];

const credentialsSchema = z
  .object({
    location: z.enum(Location),
    host: z.string().trim(),
    apiKey: z
      .string()
      .trim()
      .regex(/^[\x21-\x7e]{10,500}$/, "Paste a Rybbit API key."),
  })
  .refine(
    (value) => value.location !== Location.SelfHosted || value.host.length > 0,
    { path: ["host"], message: "Enter your Rybbit address." },
  );

const PROBLEM_COPY: Record<AnalyticsSetupProblem, string> = {
  [AnalyticsSetupProblem.HostRejected]:
    "OpenSEO can't reach that address. Use your instance's public https address.",
  [AnalyticsSetupProblem.SelfHostedUnavailable]:
    "This OpenSEO install can connect Rybbit Cloud only.",
  [AnalyticsSetupProblem.KeyRejected]:
    "Rybbit rejected this key. A key limited to scopes needs analytics:read and goals:read, and self-hosted Rybbit needs version 2.9 or later.",
  [AnalyticsSetupProblem.PlanRequired]:
    "This Rybbit plan doesn't include API access.",
  [AnalyticsSetupProblem.SiteNotFound]: "This key can't see that site.",
  [AnalyticsSetupProblem.Unreachable]:
    "Couldn't reach Rybbit. Check the address and try again.",
};

export type RybbitLookup = {
  host: string;
  apiKey: string;
  sites: { id: string; name: string; domain: string }[];
};

export function RybbitCredentialsForm({
  projectId,
  onFound,
  secondaryAction,
}: {
  projectId: string;
  onFound: (lookup: RybbitLookup) => void;
  secondaryAction?: ReactNode;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const defaultValues: { location: Location; host: string; apiKey: string } = {
    location: Location.Cloud,
    host: "",
    apiKey: "",
  };
  const form = useAppForm({
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: credentialsSchema },
    onSubmit: async ({ value }) => {
      setFormError(null);
      const credentials = {
        host:
          value.location === Location.SelfHosted
            ? value.host.trim()
            : RYBBIT_CLOUD_HOST,
        apiKey: value.apiKey.trim(),
      };
      const result = await listRybbitSites({
        data: { projectId, ...credentials },
      }).catch((error: unknown) => {
        setFormError(getStandardErrorMessage(error));
        return null;
      });
      if (!result) return;
      if (result.ok) {
        onFound({
          host: result.host,
          apiKey: credentials.apiKey,
          sites: result.sites,
        });
        return;
      }
      const message = PROBLEM_COPY[result.problem];
      if (result.problem === AnalyticsSetupProblem.HostRejected)
        form.setErrorMap({ onSubmit: { fields: { host: message } } });
      else if (result.problem === AnalyticsSetupProblem.KeyRejected)
        form.setErrorMap({ onSubmit: { fields: { apiKey: message } } });
      else setFormError(message);
    },
  });

  return (
    <form.AppForm>
      <form.Form className="o-an-form">
        <form.AppField name="location">
          {(field) => (
            <field.SelectField label="Rybbit instance" items={LOCATIONS} />
          )}
        </form.AppField>
        <form.Subscribe selector={(state) => state.values.location}>
          {(location) =>
            location === Location.SelfHosted ? (
              <form.AppField name="host">
                {(field) => (
                  <field.TextField
                    label="Rybbit address"
                    placeholder="https://rybbit.example.com"
                    inputMode="url"
                    autoComplete="off"
                  />
                )}
              </form.AppField>
            ) : null
          }
        </form.Subscribe>
        <form.AppField name="apiKey">
          {(field) => (
            <field.TextField
              label="API key"
              type="password"
              autoComplete="off"
              description="Create one in Rybbit under Settings, Organization. The analytics:read and goals:read scopes are enough."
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

export function RybbitSitePicker({
  projectId,
  lookup,
  onBack,
  onConnected,
}: {
  projectId: string;
  lookup: RybbitLookup;
  onBack: () => void;
  onConnected: () => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const items = lookup.sites.map((site) => ({
    value: site.id,
    label:
      !site.domain || site.name === site.domain
        ? site.name
        : `${site.name} (${site.domain})`,
  }));
  const form = useAppForm({
    defaultValues: { siteId: items[0]?.value ?? "" },
    onSubmit: async ({ value }) => {
      setFormError(null);
      const result = await connectRybbit({
        data: {
          projectId,
          host: lookup.host,
          apiKey: lookup.apiKey,
          siteId: value.siteId,
          // Rybbit keeps no time zone for a site; its dashboard reads days
          // in the viewer's.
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
          This key can&rsquo;t see any Rybbit sites.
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
          {(field) => <field.SelectField label="Rybbit site" items={items} />}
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
