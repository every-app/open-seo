import { useState, type ReactNode } from "react";
import { revalidateLogic } from "@tanstack/react-form";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { AnalyticsSetupProblem, UMAMI_CLOUD_HOST } from "@/shared/analytics";
import { connectUmami, listUmamiWebsites } from "@/serverFunctions/umami";

// Umami setup in two steps: Cloud or a self-hosted address and an API key,
// then the website that key can view.

enum Location {
  Cloud = "cloud",
  SelfHosted = "self_hosted",
}

const LOCATIONS = [
  { value: Location.Cloud, label: "Umami Cloud" },
  { value: Location.SelfHosted, label: "Self-hosted" },
];

// Behind an Every App gateway the gateway holds the key, so none is entered.
const credentialsSchema = (keyOnGateway: boolean) =>
  z
    .object({
      location: z.enum(Location),
      host: z.string().trim(),
      apiKey: keyOnGateway
        ? z.string()
        : z
            .string()
            .trim()
            .regex(/^[\x21-\x7e]{10,500}$/, "Paste an Umami API key."),
    })
    .refine(
      (value) =>
        value.location !== Location.SelfHosted || value.host.length > 0,
      { path: ["host"], message: "Enter your Umami address." },
    );

const PROBLEM_COPY: Record<AnalyticsSetupProblem, string> = {
  [AnalyticsSetupProblem.HostRejected]:
    "OpenSEO can't reach that address. Use your instance's public https address.",
  [AnalyticsSetupProblem.SelfHostedUnavailable]:
    "This OpenSEO install can connect Umami Cloud only.",
  [AnalyticsSetupProblem.KeyRejected]:
    "Umami rejected this key. Self-hosted Umami needs version 3.4 or later for API keys.",
  [AnalyticsSetupProblem.PlanRequired]:
    "This Umami plan doesn't include API access.",
  [AnalyticsSetupProblem.SiteNotFound]: "This key can't see that website.",
  [AnalyticsSetupProblem.Unreachable]:
    "Couldn't reach Umami. Check the address and try again.",
};

export type UmamiLookup = {
  host: string;
  apiKey: string | null;
  websites: { id: string; name: string; domain: string | null }[];
};

export function UmamiCredentialsForm({
  projectId,
  keyOnGateway,
  onFound,
  secondaryAction,
}: {
  projectId: string;
  keyOnGateway: boolean;
  onFound: (lookup: UmamiLookup) => void;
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
    validators: { onDynamic: credentialsSchema(keyOnGateway) },
    onSubmit: async ({ value }) => {
      setFormError(null);
      const credentials = {
        host:
          value.location === Location.SelfHosted
            ? value.host.trim()
            : UMAMI_CLOUD_HOST,
        apiKey: keyOnGateway ? null : value.apiKey.trim(),
      };
      const result = await listUmamiWebsites({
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
          websites: result.websites,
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
            <field.SelectField label="Umami instance" items={LOCATIONS} />
          )}
        </form.AppField>
        <form.Subscribe selector={(state) => state.values.location}>
          {(location) =>
            location === Location.SelfHosted ? (
              <form.AppField name="host">
                {(field) => (
                  <field.TextField
                    label="Umami address"
                    placeholder="https://umami.example.com"
                    inputMode="url"
                    autoComplete="off"
                  />
                )}
              </form.AppField>
            ) : null
          }
        </form.Subscribe>
        {keyOnGateway ? null : (
          <form.AppField name="apiKey">
            {(field) => (
              <field.TextField
                label="API key"
                type="password"
                autoComplete="off"
                description="Create one in Umami under Settings, API keys, as a user who can view the website."
              />
            )}
          </form.AppField>
        )}
        {formError ? (
          <p role="alert" className="o-ws-hint o-ws-error">
            {formError}
          </p>
        ) : null}
        <div className="o-an-form-actions">
          {secondaryAction}
          <form.SubmitButton>Find websites</form.SubmitButton>
        </div>
      </form.Form>
    </form.AppForm>
  );
}

export function UmamiWebsitePicker({
  projectId,
  lookup,
  onBack,
  onConnected,
}: {
  projectId: string;
  lookup: UmamiLookup;
  onBack: () => void;
  onConnected: () => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const items = lookup.websites.map((website) => ({
    value: website.id,
    label: website.domain
      ? `${website.name} (${website.domain})`
      : website.name,
  }));
  const form = useAppForm({
    defaultValues: { websiteId: items[0]?.value ?? "" },
    onSubmit: async ({ value }) => {
      setFormError(null);
      const result = await connectUmami({
        data: {
          projectId,
          host: lookup.host,
          apiKey: lookup.apiKey,
          websiteId: value.websiteId,
          // Umami keeps no time zone for a website; its dashboard reads days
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
          This key can&rsquo;t see any Umami websites.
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
        <form.AppField name="websiteId">
          {(field) => <field.SelectField label="Umami website" items={items} />}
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
