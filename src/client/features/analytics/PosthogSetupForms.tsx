import { useState, type ReactNode } from "react";
import { revalidateLogic } from "@tanstack/react-form";
import { z } from "zod";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { PosthogCloudHost, AnalyticsSetupProblem } from "@/shared/analytics";
import { connectPosthog, listPosthogProjects } from "@/serverFunctions/posthog";

// PostHog setup in two steps: the region or address and a personal API key,
// then the project that key can read.

const SELF_HOSTED = "self_hosted";
type Region = PosthogCloudHost | typeof SELF_HOSTED;

const REGIONS: { value: Region; label: string }[] = [
  { value: PosthogCloudHost.Us, label: "US Cloud" },
  { value: PosthogCloudHost.Eu, label: "EU Cloud" },
  { value: SELF_HOSTED, label: "Self-hosted" },
];

const API_KEY_PATTERN = /^phx_[A-Za-z0-9]{10,200}$/;

// Behind an Every App gateway the gateway holds the key, so none is entered.
const credentialsSchema = (keyOnGateway: boolean) =>
  z
    .object({
      region: z.enum([PosthogCloudHost.Us, PosthogCloudHost.Eu, SELF_HOSTED]),
      host: z.string().trim(),
      apiKey: keyOnGateway
        ? z.string()
        : z
            .string()
            .trim()
            .regex(
              API_KEY_PATTERN,
              "Use a personal API key. It starts with phx_.",
            ),
    })
    .refine((value) => value.region !== SELF_HOSTED || value.host.length > 0, {
      path: ["host"],
      message: "Enter your PostHog address.",
    });

const PROBLEM_COPY: Record<AnalyticsSetupProblem, string> = {
  [AnalyticsSetupProblem.HostRejected]:
    "OpenSEO can't reach that address. Use your instance's public https address.",
  [AnalyticsSetupProblem.SelfHostedUnavailable]:
    "This OpenSEO install can connect PostHog Cloud only.",
  [AnalyticsSetupProblem.KeyRejected]:
    "PostHog rejected this key. Check that it can read projects and run queries.",
  [AnalyticsSetupProblem.PlanRequired]:
    "This PostHog plan doesn't include API access.",
  [AnalyticsSetupProblem.SiteNotFound]: "This key can't see that project.",
  [AnalyticsSetupProblem.Unreachable]:
    "Couldn't reach PostHog. Check the address and try again.",
};

type Credentials = { host: string; apiKey: string | null };
export type Lookup = Credentials & {
  projects: { id: number; name: string }[];
};

/**
 * Connects one project to a PostHog project with a personal API key: enter
 * the region or address and key, pick a project, change it, or disconnect.
 */
export function CredentialsForm({
  projectId,
  keyOnGateway,
  onFound,
  secondaryAction,
}: {
  projectId: string;
  keyOnGateway: boolean;
  onFound: (lookup: Lookup) => void;
  secondaryAction?: ReactNode;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const defaultValues: { region: Region; host: string; apiKey: string } = {
    region: PosthogCloudHost.Us,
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
        host: value.region === SELF_HOSTED ? value.host.trim() : value.region,
        apiKey: keyOnGateway ? null : value.apiKey.trim(),
      };
      const result = await listPosthogProjects({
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
          projects: result.projects,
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
        <form.AppField name="region">
          {(field) => (
            <field.SelectField
              label="PostHog region"
              items={
                keyOnGateway
                  ? REGIONS.filter((region) => region.value !== SELF_HOSTED)
                  : REGIONS
              }
            />
          )}
        </form.AppField>
        <form.Subscribe selector={(state) => state.values.region}>
          {(region) => (
            <>
              {region === SELF_HOSTED ? (
                <form.AppField name="host">
                  {(field) => (
                    <field.TextField
                      label="PostHog address"
                      placeholder="https://posthog.example.com"
                      inputMode="url"
                      autoComplete="off"
                    />
                  )}
                </form.AppField>
              ) : null}
              {keyOnGateway ? null : (
                <form.AppField name="apiKey">
                  {(field) => (
                    <field.TextField
                      label="Personal API key"
                      type="password"
                      autoComplete="off"
                      placeholder="phx_…"
                      description={
                        <>
                          Give it read access to projects and queries.{" "}
                          {region === SELF_HOSTED ? null : (
                            <SafeExternalLink
                              url={`${region}/settings/user-api-keys`}
                              label="Create one in PostHog"
                              className="o-ws-ext"
                            />
                          )}
                        </>
                      }
                    />
                  )}
                </form.AppField>
              )}
            </>
          )}
        </form.Subscribe>
        {formError ? (
          <p role="alert" className="o-ws-hint o-ws-error">
            {formError}
          </p>
        ) : null}
        <div className="o-an-form-actions">
          {secondaryAction}
          <form.SubmitButton>Find projects</form.SubmitButton>
        </div>
      </form.Form>
    </form.AppForm>
  );
}

export function ProjectPicker({
  projectId,
  lookup,
  onBack,
  onConnected,
}: {
  projectId: string;
  lookup: Lookup;
  onBack: () => void;
  onConnected: () => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const items = lookup.projects.map((project) => ({
    value: String(project.id),
    label: project.name,
  }));
  const form = useAppForm({
    defaultValues: { posthogProjectId: items[0]?.value ?? "" },
    onSubmit: async ({ value }) => {
      setFormError(null);
      const result = await connectPosthog({
        data: {
          projectId,
          host: lookup.host,
          apiKey: lookup.apiKey,
          posthogProjectId: value.posthogProjectId,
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
          This key can&rsquo;t see any PostHog projects.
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
        <form.AppField name="posthogProjectId">
          {(field) => (
            <field.SelectField label="PostHog project" items={items} />
          )}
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
