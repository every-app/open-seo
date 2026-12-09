import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { revalidateLogic } from "@tanstack/react-form";
import { CaretRightIcon, DownloadSimpleIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn, CopyButton } from "@/client/components/optic";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/client/components/ui/collapsible";
import { Note, Section } from "@/client/features/settings/optic/layout";
import {
  generateIndexNowKey,
  importIndexNowKey,
  verifyIndexNowKey,
  type getIndexingSetup,
} from "@/serverFunctions/indexing";
import { formatDateTime, indexingQueryKeys } from "./indexingShared";

type Setup = Awaited<ReturnType<typeof getIndexingSetup>>;

const importSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(
      /^[a-zA-Z0-9-]{8,128}$/,
      "8 to 128 characters: letters, digits and dashes.",
    ),
  keyLocation: z
    .string()
    .trim()
    .refine(
      (value) => value === "" || value.startsWith("https://"),
      "Use the full https URL of the key file, or leave it empty.",
    ),
});

function downloadKeyFile(key: string) {
  const url = URL.createObjectURL(new Blob([key], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${key}.txt`;
  link.click();
  URL.revokeObjectURL(url);
}

/** Where the key file goes on the common ways sites are built. */
function KeyFileHelp() {
  return (
    <Collapsible>
      <CollapsibleTrigger className="o-ws-disclose">
        <CaretRightIcon aria-hidden />
        How do I add a file to my site?
      </CollapsibleTrigger>
      <CollapsibleContent className="o-ws-disclosed">
        <ul className="o-ws-bullets">
          <li>
            Site built from code: put the file in the folder your site serves
            as-is, often called <code>public</code> or <code>static</code>.
          </li>
          <li>
            WordPress: upload it with your host&apos;s file manager or SFTP to
            the folder that holds <code>wp-config.php</code>.
          </li>
          <li>
            Website builders like Webflow, Shopify, Squarespace and Wix usually
            don&apos;t let you add files at the root. Import the key your
            builder already publishes instead, if it supports IndexNow.
          </li>
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

function ImportKeyForm({
  projectId,
  onDone,
}: {
  projectId: string;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const form = useAppForm({
    defaultValues: { key: "", keyLocation: "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: importSchema },
    onSubmit: async ({ value, formApi }) => {
      const result = await importIndexNowKey({
        data: {
          projectId,
          key: value.key,
          keyLocation: value.keyLocation || undefined,
        },
      });
      if (!result.ok) {
        formApi.setErrorMap({
          onSubmit: { fields: { keyLocation: result.error } },
        });
        return;
      }
      await queryClient.invalidateQueries({
        queryKey: indexingQueryKeys.setup(projectId),
      });
      toast.success("Key imported. Verify it to start using IndexNow.");
      onDone();
    },
  });

  return (
    <form.AppForm>
      <form.Form className="space-y-3">
        <form.AppField name="key">
          {(field) => (
            <field.TextField
              label="Existing key"
              className="font-mono"
              autoComplete="off"
              required
            />
          )}
        </form.AppField>
        <form.AppField name="keyLocation">
          {(field) => (
            <field.TextField
              label="Key file URL (optional)"
              description="Only if the file is not at /{key}.txt on your site's root. IndexNow then accepts only URLs under that file's folder."
              className="font-mono"
              placeholder="https://example.com/keys/your-key.txt"
            />
          )}
        </form.AppField>
        <div className="fk-ix-line">
          <form.SubmitButton size="sm">Import key</form.SubmitButton>
          <Btn variant="quiet" size="sm" onClick={onDone}>
            Cancel
          </Btn>
        </div>
      </form.Form>
    </form.AppForm>
  );
}

/**
 * The IndexNow key: generate or import it, publish the exact file at its URL,
 * then verify that the site serves it.
 */
export function IndexNowKeyCard({
  projectId,
  setup,
}: {
  projectId: string;
  setup: Setup;
}) {
  const queryClient = useQueryClient();
  const [importing, setImporting] = useState(false);
  const { indexNow, canManage } = setup;
  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: indexingQueryKeys.setup(projectId),
    });

  const generate = useMutation({
    mutationFn: () => generateIndexNowKey({ data: { projectId } }),
    onSuccess: () => void refresh(),
  });
  const verify = useMutation({
    mutationFn: () => verifyIndexNowKey({ data: { projectId } }),
    onSuccess: (result) => {
      if (result.verified) toast.success("Key file verified");
      void refresh();
    },
  });

  return (
    <Section
      title="IndexNow key"
      description="IndexNow shares each notice with Bing, Yandex, Naver, Seznam and other participants. Google does not take part."
    >
      <div className="fk-ix-body">
        {!canManage ? (
          <p className="text-(--o-ink-2)">
            Ask an organization owner or admin to set up IndexNow.
          </p>
        ) : importing ? (
          <ImportKeyForm
            projectId={projectId}
            onDone={() => setImporting(false)}
          />
        ) : !indexNow.key ? (
          <>
            <div className="fk-ix-line">
              <Btn
                size="sm"
                variant="primary"
                pending={generate.isPending}
                disabled={!setup.host}
                onClick={() => generate.mutate()}
              >
                Generate key
              </Btn>
              <Btn size="sm" onClick={() => setImporting(true)}>
                Import existing key
              </Btn>
            </div>
            {!setup.host && (
              <p className="text-(--o-ink-2)">
                Set the project&apos;s website domain first.
              </p>
            )}
          </>
        ) : null}

        {indexNow.key && !importing && (
          <>
            <div className="fk-ix-stack">
              <p>
                Publish a plain-text file at this URL containing only the key:
              </p>
              <div className="fk-ix-line">
                <code className="fk-ix-code">
                  {indexNow.keyFileUrl ?? "Set the project's domain first"}
                </code>
                {indexNow.keyFileUrl && (
                  <CopyButton
                    value={indexNow.keyFileUrl}
                    successMessage="Key file URL copied"
                    label="Copy URL"
                  />
                )}
              </div>
              <div className="fk-ix-line">
                <code className="fk-ix-code">{indexNow.keyFileContent}</code>
                <CopyButton
                  value={indexNow.keyFileContent ?? ""}
                  successMessage="Key copied"
                  label="Copy content"
                />
              </div>
              {!indexNow.verifiedAt && !indexNow.keyLocation && (
                <>
                  <div>
                    <Btn
                      size="sm"
                      icon={<DownloadSimpleIcon aria-hidden />}
                      onClick={() => downloadKeyFile(indexNow.key ?? "")}
                    >
                      Download key file
                    </Btn>
                  </div>
                  <KeyFileHelp />
                </>
              )}
            </div>

            {indexNow.verifiedAt ? (
              <Note tone="ok">
                Verified {formatDateTime(indexNow.verifiedAt)}
              </Note>
            ) : indexNow.lastError ? (
              <Note tone="warn">{indexNow.lastError}</Note>
            ) : null}

            {canManage && (
              <div className="fk-ix-line">
                <Btn
                  size="sm"
                  variant={indexNow.verifiedAt ? "secondary" : "primary"}
                  pending={verify.isPending}
                  onClick={() => verify.mutate()}
                >
                  {indexNow.verifiedAt ? "Verify again" : "Verify key file"}
                </Btn>
                <Btn
                  size="sm"
                  variant="quiet"
                  onClick={() => setImporting(true)}
                >
                  Use a different key
                </Btn>
              </div>
            )}
          </>
        )}
      </div>
    </Section>
  );
}
