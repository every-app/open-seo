import { useId } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  CaretRightIcon,
  CheckCircleIcon,
  XCircleIcon,
  DownloadSimpleIcon,
  ArrowClockwiseIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { z } from "zod";
import { revalidateLogic } from "@tanstack/react-form";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn, CopyButton } from "@/client/components/optic";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/client/components/ui/collapsible";
import { Step } from "@/client/features/every-app/Step";
import { getFieldError } from "@/client/lib/forms";
import {
  type checkIndexNowKeyFiles,
  submitIndexNowUrls,
} from "@/serverFunctions/indexnow";

const urlsSchema = z.object({
  urls: z
    .string()
    .refine((value) => splitUrls(value).length > 0, "Enter at least one URL."),
});

function splitUrls(value: string) {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

const AGENT_PROMPT = "Submit the pages I just published to IndexNow.";

export type KeyFileHost = Awaited<
  ReturnType<typeof checkIndexNowKeyFiles>
>["hosts"][number];

const KEY_FILE_LABELS: Record<KeyFileHost["status"], string> = {
  found: "Found",
  missing: "Not found",
  wrong_content: "Should contain only the key",
  redirects: "Redirects. The file must load at this address itself",
  moved: "Redirects to another address",
  unreachable: "Couldn't reach this address",
  unknown: "Couldn't check right now",
};

// A host that forwards to another one or doesn't load has no pages to
// submit, so it doesn't need the file.
const isUnused = (host: KeyFileHost) =>
  host.status === "moved" || host.status === "unreachable";

export const isKeyFileProblem = (status: KeyFileHost["status"]) =>
  status === "missing" || status === "wrong_content" || status === "redirects";

/** Every address with pages to submit serves the key file. */
export function isVerified(hosts: KeyFileHost[]) {
  const used = hosts.filter((host) => !isUnused(host));
  return used.length > 0 && used.every((host) => host.status === "found");
}

const pluralUrls = (count: number) => `${count} URL${count === 1 ? "" : "s"}`;

function downloadKeyFile(key: string) {
  const url = URL.createObjectURL(new Blob([key], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${key}.txt`;
  link.click();
  URL.revokeObjectURL(url);
}

/** The key file to host, then the pages to submit. */
export function IndexNowSteps({
  projectId,
  domain,
  indexNowKey,
  hosts,
  isChecking,
  onCheck,
}: {
  projectId: string;
  domain: string;
  indexNowKey: string;
  hosts: KeyFileHost[] | undefined;
  isChecking: boolean;
  onCheck: () => void;
}) {
  const urlsId = useId();
  const submitMutation = useMutation({
    mutationFn: (urls: string[]) =>
      submitIndexNowUrls({ data: { projectId, urls } }),
  });

  const form = useAppForm({
    defaultValues: { urls: "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: urlsSchema },
    onSubmit: async ({ value, formApi }) => {
      const result = await submitMutation.mutateAsync(splitUrls(value.urls));
      const failed = result.hosts.filter((host) => host.status === "failed");
      const sent = result.hosts
        .filter((host) => host.status === "submitted")
        .reduce((count, host) => count + host.urlCount, 0);

      for (const host of failed) {
        toast.error("Couldn't submit to IndexNow", {
          description: host.message,
          duration: 10_000,
        });
      }
      if (sent > 0) toast.success(`Submitted ${pluralUrls(sent)}`);
      if (result.skipped.length > 0) {
        toast.warning(
          `Skipped ${pluralUrls(result.skipped.length)} not on ${domain}`,
        );
      }
      if (failed.length > 0) onCheck();
      if (failed.length === 0 && sent > 0) formApi.reset();
    },
  });

  return (
    <ol className="o-ws-steps">
      <KeyFileStep
        domain={domain}
        indexNowKey={indexNowKey}
        hosts={hosts}
        isChecking={isChecking}
        onCheck={onCheck}
      />
      <Step title="Submit pages when you publish or update them">
        <p>Paste just the pages that changed, not your whole site.</p>
        <form.AppForm>
          <form.Form className="o-ws-indexnow-form">
            <form.Field name="urls">
              {(field) => {
                const error = getFieldError(field.state.meta.errors);
                return (
                  <div className="o-ws-stack">
                    <label htmlFor={urlsId} className="o-ws-faint">
                      URLs, one per line
                    </label>
                    <textarea
                      id={urlsId}
                      data-slot="textarea"
                      className="o-ws-mono"
                      name={field.name}
                      rows={4}
                      value={field.state.value}
                      onChange={(event) =>
                        field.handleChange(event.target.value)
                      }
                      onBlur={field.handleBlur}
                      placeholder={`https://${domain}/new-page`}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? `${urlsId}-error` : undefined}
                    />
                    {error ? (
                      <p
                        id={`${urlsId}-error`}
                        className="o-ws-hint o-ws-error"
                        role="alert"
                      >
                        {error}
                      </p>
                    ) : null}
                  </div>
                );
              }}
            </form.Field>
            <form.Subscribe selector={(state) => state.isSubmitting}>
              {(isSubmitting) => (
                <Btn
                  type="submit"
                  variant="primary"
                  size="sm"
                  className="o-ws-fit"
                  pending={isSubmitting}
                >
                  Submit to IndexNow
                </Btn>
              )}
            </form.Subscribe>
          </form.Form>
        </form.AppForm>
        <div className="o-ws-agent-tip">
          <div>
            <p>
              Or ask your agent:{" "}
              <span className="o-ws-quote">“{AGENT_PROMPT}”</span>
            </p>
            <p className="o-ws-faint">
              If it can edit your site&rsquo;s code, it can add the key file
              too.
            </p>
          </div>
          <CopyButton
            value={AGENT_PROMPT}
            successMessage="Prompt copied"
            label="Copy prompt"
            variant="quiet"
            iconOnly
          />
        </div>
      </Step>
    </ol>
  );
}

function KeyFileStep({
  domain,
  indexNowKey,
  hosts,
  isChecking,
  onCheck,
}: {
  domain: string;
  indexNowKey: string;
  hosts: KeyFileHost[] | undefined;
  isChecking: boolean;
  onCheck: () => void;
}) {
  const used = hosts?.filter((host) => !isUnused(host)) ?? [];
  // Until the check answers, list both addresses without a status.
  const shown: { host: string; status?: KeyFileHost["status"] }[] = !hosts
    ? [{ host: domain }, { host: `www.${domain}` }]
    : used.length > 0
      ? used
      : hosts;
  const verified = hosts !== undefined && isVerified(hosts);

  return (
    <Step
      done={verified}
      title={
        verified ? "Your key file is set up" : "Add this key file to your site"
      }
    >
      {verified ? null : (
        <>
          <Btn
            size="sm"
            className="o-ws-fit"
            icon={<DownloadSimpleIcon aria-hidden />}
            onClick={() => downloadKeyFile(indexNowKey)}
          >
            Download key file
          </Btn>
          <p>Put it at the root of your site, so it opens at:</p>
        </>
      )}
      <ul className="o-ws-keyfiles">
        {shown.map((host) => (
          <li key={host.host}>
            <SafeExternalLink
              url={`https://${host.host}/${indexNowKey}.txt`}
              label={`https://${host.host}/${indexNowKey}.txt`}
              className="o-ws-ext o-ws-mono"
            />
            {host.status ? <KeyFileStatus status={host.status} /> : null}
          </li>
        ))}
      </ul>
      <Btn
        size="sm"
        variant="quiet"
        className="o-ws-fit o-ws-tight"
        icon={<ArrowClockwiseIcon aria-hidden />}
        pending={isChecking}
        onClick={onCheck}
      >
        Check again
      </Btn>
      {verified ? null : (
        <Collapsible>
          <CollapsibleTrigger className="o-ws-disclose">
            <CaretRightIcon aria-hidden />
            How do I add a file to my site?
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="o-ws-bullets o-ws-disclosed">
              <li>
                Site built from code: put the file in the folder your site
                serves as-is, often called <code>public</code> or{" "}
                <code>static</code>.
              </li>
              <li>
                WordPress: upload it with your host's file manager or SFTP to
                the folder that holds <code>wp-config.php</code>. SEO plugins
                like Rank Math can also submit to IndexNow for you.
              </li>
              <li>
                On Cloudflare: turn on Crawler Hints in Cloudflare's caching
                settings and it submits changed pages to IndexNow for you.
              </li>
              <li>
                Website builders like Webflow, Shopify, Squarespace and Wix
                usually don't let you add files at the root. Check whether yours
                already supports IndexNow.
              </li>
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </Step>
  );
}

function KeyFileStatus({ status }: { status: KeyFileHost["status"] }) {
  const problem = isKeyFileProblem(status);
  const Icon =
    status === "found" ? CheckCircleIcon : problem ? XCircleIcon : undefined;
  return (
    <span
      className="o-ws-keystatus"
      data-tone={status === "found" ? "ok" : problem ? "bad" : undefined}
    >
      {Icon ? <Icon aria-hidden /> : null}
      {KEY_FILE_LABELS[status]}
    </span>
  );
}
