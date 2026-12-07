import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { revalidateLogic } from "@tanstack/react-form";
import { InfoIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { z } from "zod";
import { PlausibleLogo } from "./PlausibleLogo";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn, ConfirmAction, Panel } from "@/client/components/optic";
import { Checkbox } from "@/client/components/ui/checkbox";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/client/components/ui/tooltip";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  connectPlausible,
  disconnectPlausible,
  getPlausibleConnection,
  listPlausibleSites,
} from "@/serverFunctions/plausible";
import {
  PLAUSIBLE_PROBLEM_MESSAGES,
  plausibleReportQueryKey,
  type PlausibleProblem,
} from "@/shared/plausible";

// Problems that explain a failed lookup; the rest just fall back to typing.
const SHOWN_LOOKUP_PROBLEMS = new Set<PlausibleProblem>([
  "invalid_key",
  "invalid_address",
  "no_stats_api",
  "self_hosted_unavailable",
]);

const connectSchema = z
  .object({
    siteId: z.string().trim().min(1, "Enter the site's domain."),
    apiKey: z.string().trim().min(1, "Paste a Stats API key."),
    selfHosted: z.boolean(),
    baseUrl: z.string().trim(),
  })
  .refine((values) => !values.selfHosted || values.baseUrl, {
    path: ["baseUrl"],
    message: "Enter your Plausible server's address.",
  });

/** Connects one project to a Plausible site with a Stats API key. */
export function PlausibleConnectionCard({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const titleId = React.useId();
  const [confirmingDisconnect, setConfirmingDisconnect] = React.useState(false);
  const queryKey = ["plausibleConnection", projectId];
  const connectionQuery = useQuery({
    queryKey,
    queryFn: () => getPlausibleConnection({ data: { projectId } }),
  });

  const afterChange = () => {
    void queryClient.invalidateQueries({ queryKey });
    void queryClient.invalidateQueries({
      queryKey: plausibleReportQueryKey(projectId),
    });
    void queryClient.invalidateQueries({
      queryKey: ["dashboardActivation", projectId],
    });
  };

  const connectMutation = useMutation({
    meta: { errorToast: false },
    mutationFn: (values: z.infer<typeof connectSchema>) =>
      connectPlausible({
        data: {
          projectId,
          siteId: values.siteId,
          apiKey: values.apiKey,
          baseUrl: values.selfHosted ? values.baseUrl : undefined,
        },
      }),
  });
  const disconnectMutation = useMutation({
    meta: { errorToast: false },
    mutationFn: () => disconnectPlausible({ data: { projectId } }),
    onSuccess: () => {
      toast.success("Plausible disconnected from this project");
      setConfirmingDisconnect(false);
      afterChange();
    },
  });

  const sitesMutation = useMutation({
    meta: { errorToast: false },
    mutationFn: (values: { apiKey: string; baseUrl?: string }) =>
      listPlausibleSites({ data: { projectId, ...values } }),
    onSuccess: (result, lookedUp) => {
      const current = lookupInput();
      // A slower, older lookup must not pick a site for the current key.
      if (
        "sites" in result &&
        result.suggested &&
        current?.apiKey === lookedUp.apiKey &&
        current.baseUrl === lookedUp.baseUrl &&
        !form.getFieldValue("siteId")
      ) {
        form.setFieldValue("siteId", result.suggested);
      }
    },
  });
  const lookupInput = () => {
    const { apiKey, selfHosted, baseUrl } = form.state.values;
    if (!apiKey.trim() || (selfHosted && !baseUrl.trim())) return null;
    return {
      apiKey: apiKey.trim(),
      baseUrl: selfHosted ? baseUrl.trim() : undefined,
    };
  };
  const findSites = () => {
    const input = lookupInput();
    if (input) sitesMutation.mutate(input);
  };
  const forgetSites = () => {
    form.setFieldValue("siteId", "");
    sitesMutation.reset();
  };
  // A key belongs to the Plausible it was pasted for: never send it elsewhere.
  const changeDestination = () => {
    form.setFieldValue("apiKey", "");
    forgetSites();
  };
  const lookup = sitesMutation.data;
  // A full page may not hold the site, so typing stays possible then.
  const sites =
    lookup && "sites" in lookup && lookup.sites.length < 100
      ? lookup.sites
      : [];
  const lookupProblem =
    lookup && "problem" in lookup && SHOWN_LOOKUP_PROBLEMS.has(lookup.problem)
      ? lookup.problem
      : null;

  const form = useAppForm({
    defaultValues: {
      siteId: "",
      apiKey: "",
      selfHosted: false,
      baseUrl: "",
    },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: connectSchema },
    onSubmit: async ({ value, formApi }) => {
      const result = await connectMutation.mutateAsync(value);
      if ("problem" in result) return;
      toast.success("Plausible connected");
      formApi.reset();
      sitesMutation.reset();
      afterChange();
    },
  });

  const connection = connectionQuery.data?.connection ?? null;
  const canManage = connectionQuery.data?.canManage ?? false;

  return (
    <Panel className="o-ws-gcard" labelledBy={titleId}>
      <header className="o-ws-gcard-head">
        <PlausibleLogo className="o-ws-gcard-logo" />
        <h2 className="o-panel-title" id={titleId}>
          Plausible Analytics
        </h2>
        {connectionQuery.isSuccess ? (
          <span
            className="o-ws-status"
            data-tone={connection ? "ok" : undefined}
          >
            {connection ? "Connected" : "Not connected"}
          </span>
        ) : null}
      </header>
      <div className="o-ws-gcard-body">
        {connectionQuery.isPending ? (
          <div
            role="status"
            aria-label="Loading connection"
            className="o-ws-gcard-wait"
          >
            <span className="o-ghost" style={{ width: "62%" }} />
          </div>
        ) : connectionQuery.isError ? (
          <ProblemNote>
            {getStandardErrorMessage(
              connectionQuery.error,
              "Couldn't check this project's connection.",
            )}
          </ProblemNote>
        ) : connection ? (
          <>
            <div className="o-ws-gcard-prop">
              <p className="o-ws-gcard-prop-name">{connection.siteId}</p>
              <p className="o-ws-gcard-prop-meta">
                {connection.baseUrl === "https://plausible.io" ? (
                  <span>Plausible Cloud</span>
                ) : (
                  <>
                    <span>Self-hosted</span>
                    <span>{new URL(connection.baseUrl).host}</span>
                  </>
                )}
              </p>
            </div>
            {canManage ? (
              <div className="o-ws-gcard-actions">
                <Btn
                  variant="quiet"
                  size="sm"
                  className="o-ws-quiet-danger"
                  pending={disconnectMutation.isPending}
                  onClick={() => setConfirmingDisconnect(true)}
                >
                  Disconnect project
                </Btn>
              </div>
            ) : null}
          </>
        ) : !canManage ? (
          <p className="o-ws-gcard-hint">
            An organization admin connects Plausible for this project.
          </p>
        ) : !connectionQuery.data.canStoreKey ? (
          <p className="o-ws-gcard-hint">
            An admin sets <code>BETTER_AUTH_SECRET</code> to at least 32 random
            characters in the deployment&rsquo;s environment, then redeploys. It
            encrypts the API key.
          </p>
        ) : (
          <form.AppForm>
            <form.Form className="flex flex-col gap-4">
              {connectionQuery.data.canSelfHost ? (
                <form.Field name="selfHosted">
                  {(field) => (
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={field.state.value}
                        onCheckedChange={(checked) => {
                          field.handleChange(checked);
                          changeDestination();
                        }}
                      />
                      Self-hosted Plausible (Community Edition)
                    </label>
                  )}
                </form.Field>
              ) : null}
              <form.Subscribe selector={(state) => state.values.selfHosted}>
                {(selfHosted) =>
                  selfHosted ? (
                    <form.AppField
                      name="baseUrl"
                      listeners={{ onChange: changeDestination }}
                    >
                      {(field) => (
                        <field.TextField
                          label="Plausible address"
                          placeholder="https://analytics.example.com"
                          autoComplete="off"
                          spellCheck={false}
                        />
                      )}
                    </form.AppField>
                  ) : null
                }
              </form.Subscribe>
              <form.AppField
                name="apiKey"
                listeners={{ onChange: forgetSites, onBlur: findSites }}
              >
                {(field) => (
                  <field.TextField
                    label={<ApiKeyLabel />}
                    // A masked text field: password managers offer saved
                    // logins for type="password", which an API key never is.
                    className="[-webkit-text-security:disc]"
                    autoComplete="off"
                    spellCheck={false}
                    data-1p-ignore
                    data-lpignore="true"
                    data-bwignore
                    data-ph-mask
                  />
                )}
              </form.AppField>
              {lookupProblem ? (
                <ProblemNote>
                  {PLAUSIBLE_PROBLEM_MESSAGES[lookupProblem]}
                </ProblemNote>
              ) : null}
              <form.Subscribe
                selector={(state) => state.values.apiKey.trim() !== ""}
              >
                {(hasKey) =>
                  hasKey ? (
                    <form.AppField name="siteId">
                      {(field) =>
                        sites.length ? (
                          <field.SelectField
                            label="Site"
                            items={sites.map((site) => ({
                              value: site,
                              label: site,
                            }))}
                          />
                        ) : (
                          <field.TextField
                            label="Site"
                            placeholder="example.com"
                            autoComplete="off"
                            spellCheck={false}
                          />
                        )
                      }
                    </form.AppField>
                  ) : null
                }
              </form.Subscribe>
              <form.Subscribe selector={(state) => state.isSubmitting}>
                {(isSubmitting) => (
                  <div className="o-ws-gcard-actions">
                    <Btn
                      type="submit"
                      variant="primary"
                      size="sm"
                      pending={isSubmitting}
                    >
                      Connect Plausible
                    </Btn>
                  </div>
                )}
              </form.Subscribe>
            </form.Form>
          </form.AppForm>
        )}
        {connectMutation.data && "problem" in connectMutation.data ? (
          <ProblemNote>
            {PLAUSIBLE_PROBLEM_MESSAGES[connectMutation.data.problem]}
          </ProblemNote>
        ) : null}
        {connectMutation.isError || disconnectMutation.isError ? (
          <ProblemNote>
            {getStandardErrorMessage(
              connectMutation.error ?? disconnectMutation.error,
            )}
          </ProblemNote>
        ) : null}
      </div>
      {confirmingDisconnect ? (
        <ConfirmAction
          title="Disconnect Plausible?"
          confirmLabel="Disconnect"
          pending={disconnectMutation.isPending}
          onClose={() => setConfirmingDisconnect(false)}
          onConfirm={() => disconnectMutation.mutate()}
        >
          This project stops showing Plausible data and the API key is deleted
          from OpenSEO.
        </ConfirmAction>
      ) : null}
    </Panel>
  );
}

function ApiKeyLabel() {
  return (
    <span className="flex items-center gap-1.5">
      Stats API key
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-label="Where to find the Stats API key"
              className="text-(--o-ink-2)"
            />
          }
        >
          <InfoIcon className="size-3.5" />
        </TooltipTrigger>
        <TooltipContent>
          In Plausible: Settings, API Keys, New API Key, Stats API.
        </TooltipContent>
      </Tooltip>
    </span>
  );
}

function ProblemNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="o-ws-note o-ws-note-bad" role="alert">
      <span className="o-ws-note-text">{children}</span>
    </div>
  );
}
