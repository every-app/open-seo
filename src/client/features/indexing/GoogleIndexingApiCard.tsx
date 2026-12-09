import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { revalidateLogic } from "@tanstack/react-form";
import { toast } from "sonner";
import { z } from "zod";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn, ConfirmAction, CopyButton } from "@/client/components/optic";
import { Note, Section } from "@/client/features/settings/optic/layout";
import {
  checkGoogleIndexing,
  removeGoogleIndexing,
  saveGoogleIndexing,
  type getIndexingSetup,
} from "@/serverFunctions/indexing";
import type { GoogleIndexingStatus } from "@/shared/indexing";
import { formatDateTime, indexingQueryKeys } from "./indexingShared";

type Setup = Awaited<ReturnType<typeof getIndexingSetup>>;
type GoogleIndexing = Setup["googleIndexing"];

const STATUS_MARKS: Record<
  GoogleIndexingStatus,
  { label: string; tone?: "ok" | "warn" | "bad" }
> = {
  ok: { label: "Working", tone: "ok" },
  not_configured: { label: "Not set up" },
  invalid_key: { label: "Invalid key", tone: "bad" },
  api_disabled: { label: "API not enabled", tone: "warn" },
  not_owner: { label: "Not an owner", tone: "warn" },
  quota_exceeded: { label: "Quota exceeded", tone: "warn" },
  error: { label: "Check failed", tone: "bad" },
};

const formSchema = z.object({
  serviceAccountJson: z.string(),
  sampleUrl: z
    .string()
    .trim()
    .refine(
      (value) => value === "" || /^https?:\/\//i.test(value),
      "Use a full URL, or leave it empty for the home page.",
    ),
});

function KeyForm({
  projectId,
  current,
  onDone,
}: {
  projectId: string;
  current: GoogleIndexing;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const replacing = current.status !== "not_configured";
  const form = useAppForm({
    defaultValues: {
      serviceAccountJson: "",
      sampleUrl: current.customSampleUrl ?? "",
    },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: formSchema },
    onSubmit: async ({ value, formApi }) => {
      const result = await saveGoogleIndexing({
        data: {
          projectId,
          serviceAccountJson: value.serviceAccountJson || undefined,
          sampleUrl: value.sampleUrl || null,
        },
      });
      if (!result.ok) {
        formApi.setErrorMap({
          onSubmit: { fields: { [result.field]: result.error } },
        });
        return;
      }
      await queryClient.invalidateQueries({
        queryKey: indexingQueryKeys.setup(projectId),
      });
      toast.success(
        result.googleIndexing.status === "ok"
          ? "Saved. The connection works."
          : "Saved. See what is still missing.",
      );
      onDone();
    },
  });

  return (
    <form.AppForm>
      <form.Form className="space-y-3">
        <form.AppField name="serviceAccountJson">
          {(field) => (
            <field.TextareaField
              label="Service account JSON key"
              description={
                replacing
                  ? "Leave empty to keep the saved key. It is stored encrypted and never shown again."
                  : "The whole key file from Google Cloud. It is stored encrypted and never shown again."
              }
              className="h-32 font-mono text-xs"
              placeholder='{ "type": "service_account", ... }'
              autoComplete="off"
              spellCheck={false}
            />
          )}
        </form.AppField>
        <form.AppField name="sampleUrl">
          {(field) => (
            <field.TextField
              label="Sample URL (optional)"
              description="A page on your site to check ownership with, ideally a job posting. Empty means the home page."
              className="font-mono"
              placeholder={current.sampleUrl ?? "https://example.com/jobs/1"}
            />
          )}
        </form.AppField>
        <div className="fk-ix-line">
          <form.SubmitButton size="sm">Save and check</form.SubmitButton>
          <Btn variant="quiet" size="sm" onClick={onDone}>
            Cancel
          </Btn>
        </div>
      </form.Form>
    </form.AppForm>
  );
}

function StatusDetails({ google }: { google: GoogleIndexing }) {
  return (
    <Note
      tone={
        google.status === "ok"
          ? "ok"
          : google.status === "not_configured"
            ? "info"
            : "warn"
      }
    >
      <p>{google.reason}</p>
      {google.steps.length > 0 && (
        <>
          <ol className="list-decimal space-y-1 pl-4">
            {google.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {google.fixUrl && (
            <p>
              <SafeExternalLink
                url={google.fixUrl}
                label={
                  google.status === "api_disabled"
                    ? "Enable the API in Google Cloud"
                    : "Open Search Console users"
                }
                className="o-ws-ext"
              />
            </p>
          )}
        </>
      )}
    </Note>
  );
}

/**
 * Google's Indexing API: the project's service account and whether Google
 * accepts it. OpenSEO only checks the connection; the site sends the
 * notifications for its job-posting pages.
 */
export function GoogleIndexingApiCard({
  projectId,
  setup,
}: {
  projectId: string;
  setup: Setup;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const { googleIndexing: google, canManage } = setup;
  const configured = google.status !== "not_configured";
  const mark = STATUS_MARKS[google.status];
  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: indexingQueryKeys.setup(projectId),
    });

  const check = useMutation({
    mutationFn: () => checkGoogleIndexing({ data: { projectId } }),
    onSuccess: (result) => {
      if (result.status === "ok") toast.success("The connection works");
      void refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => removeGoogleIndexing({ data: { projectId } }),
    onSuccess: () => {
      setConfirmingRemove(false);
      void refresh();
    },
  });

  return (
    <Section
      title="Google Indexing API"
      description="Only for pages with JobPosting or BroadcastEvent structured data. Google may ignore other pages sent through it, or treat that use as spam. OpenSEO checks the service account; your site sends the notifications."
      actions={
        <span className="o-ws-status" data-tone={mark.tone}>
          {mark.label}
        </span>
      }
    >
      <div className="fk-ix-body">
        {configured && (
          <div className="fk-ix-stack">
            <div className="fk-ix-line">
              <span className="text-(--o-ink-2)">Service account</span>
              <code className="fk-ix-code">{google.clientEmail}</code>
              {google.clientEmail && (
                <CopyButton
                  value={google.clientEmail}
                  successMessage="Email copied"
                  label="Copy email"
                />
              )}
            </div>
            <p className="text-(--o-ink-2)">
              Checked with{" "}
              <span className="fk-mono break-all">{google.sampleUrl}</span>
              {google.lastCheckedAt &&
                ` · last check ${formatDateTime(google.lastCheckedAt)}`}
              {google.statusChangedAt &&
                ` · ${google.status === "ok" ? "working" : "failing"} since ${formatDateTime(google.statusChangedAt)}`}
            </p>
          </div>
        )}

        {!editing && <StatusDetails google={google} />}

        {!canManage ? (
          <p className="text-(--o-ink-2)">
            Ask an organization owner or admin to set up the Google Indexing
            API.
          </p>
        ) : editing ? (
          <KeyForm
            projectId={projectId}
            current={google}
            onDone={() => setEditing(false)}
          />
        ) : (
          <div className="fk-ix-line">
            {configured ? (
              <>
                <Btn
                  size="sm"
                  variant="primary"
                  pending={check.isPending}
                  onClick={() => check.mutate()}
                >
                  Check now
                </Btn>
                <Btn size="sm" onClick={() => setEditing(true)}>
                  Edit key or URL
                </Btn>
                <Btn
                  size="sm"
                  variant="quiet"
                  className="o-ws-quiet-danger"
                  onClick={() => setConfirmingRemove(true)}
                >
                  Remove
                </Btn>
              </>
            ) : (
              <Btn size="sm" variant="primary" onClick={() => setEditing(true)}>
                Add service account key
              </Btn>
            )}
          </div>
        )}
      </div>
      {confirmingRemove && (
        <ConfirmAction
          title="Remove the Google Indexing API key?"
          confirmLabel="Remove"
          pending={remove.isPending}
          onConfirm={() => remove.mutate()}
          onClose={() => setConfirmingRemove(false)}
        >
          OpenSEO deletes the saved service account key and stops checking it.
          Nothing changes in Google Cloud or Search Console.
        </ConfirmAction>
      )}
    </Section>
  );
}
