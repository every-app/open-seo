import { useId } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { z } from "zod";
import { revalidateLogic } from "@tanstack/react-form";
import { useAppForm } from "@/client/components/form/useAppForm";
import { useFieldContext } from "@/client/components/form/formContext";
import { Spinner } from "@/client/components/optic";
import { getFieldError } from "@/client/lib/forms";
import { useAuditCapabilities } from "@/client/features/audit/shared";
import { isEveryAppClientAuthMode } from "@/lib/auth-mode";
import { saveCrawlerCredential } from "@/serverFunctions/crawlerAccess";
import {
  isCrawlerAccessExpired,
  parseSignatureExpiry,
} from "@/shared/crawler-access";

export const crawlerCredentialsQueryKey = ["crawler-credentials"];
export const saveCrawlerCredentialMutationKey = ["save-crawler-credential"];

/**
 * CRAWLER_ACCESS_SECRET is optional on Every App and on self-hosts, so the form
 * and the Shopify crawl warning say how to set it instead of failing on save.
 */
export function CrawlerAccessSetupHint() {
  if (isEveryAppClientAuthMode()) {
    return (
      <>
        An admin sets <code>CRAWLER_ACCESS_SECRET</code> with{" "}
        <code>
          pnpm everyapp secret set CRAWLER_ACCESS_SECRET --app openseo
        </code>
        .
      </>
    );
  }
  return (
    <>
      An admin sets <code>CRAWLER_ACCESS_SECRET</code> to at least 32 random
      characters in the deployment's environment, then redeploys.
    </>
  );
}

/** Whether to show the setup hint, once the server has said. */
export function useCrawlerAccessNeedsSetup(projectId: string) {
  return useAuditCapabilities(projectId).data?.canStoreCrawlerAccess === false;
}

const signatureSchema = z.object({
  host: z.string().trim().min(1, "Enter a domain."),
  signatureInput: z
    .string()
    .trim()
    .min(1, "Enter Signature-Input.")
    .refine(
      (value) => !isCrawlerAccessExpired(parseSignatureExpiry(value)),
      "This signature has already expired. Create a new one in Shopify admin.",
    ),
  signature: z.string().trim().min(1, "Enter Signature."),
});

/**
 * The two values a merchant copies out of Shopify admin. `Signature-Agent` is
 * a constant we add ourselves, so it is not asked for here.
 */
export function CrawlerAccessForm({
  projectId,
  initialHost,
  lockHost = false,
  onSaved,
}: {
  /** The project (website) the signature is stored on. */
  projectId: string;
  initialHost: string;
  lockHost?: boolean;
  onSaved?: () => void;
}) {
  const queryClient = useQueryClient();

  const saveMutation = useMutation({
    mutationKey: saveCrawlerCredentialMutationKey,
    mutationFn: (values: z.infer<typeof signatureSchema>) =>
      saveCrawlerCredential({
        data: { projectId, ...values },
      }),
    onSuccess: async (result) => {
      if ("problem" in result) return;
      await queryClient.invalidateQueries({
        queryKey: crawlerCredentialsQueryKey,
      });
      toast.success(`Crawler access saved for ${result.credential.host}`);
      onSaved?.();
    },
  });

  const form = useAppForm({
    defaultValues: { host: initialHost, signatureInput: "", signature: "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: signatureSchema },
    onSubmit: async ({ value, formApi }) => {
      const result = await saveMutation.mutateAsync(value);
      if ("problem" in result) {
        const { problem } = result;
        formApi.setErrorMap({
          onSubmit: {
            fields: {
              signatureInput:
                problem.reason === "wrong_domain"
                  ? `This signature was created for ${problem.signedHost}, not ${problem.host}. In Shopify admin, create a signature for ${problem.host}.`
                  : `Shopify won't accept this signature for ${problem.host}. Check that you created it for ${problem.host} and copied both values in full.`,
            },
          },
        });
        return;
      }
      formApi.reset({ ...value, signatureInput: "", signature: "" });
    },
  });

  if (useCrawlerAccessNeedsSetup(projectId)) {
    return (
      <p className="text-sm text-(--o-ink-2)">
        Crawler access isn't set up yet. <CrawlerAccessSetupHint />
      </p>
    );
  }

  return (
    <form.AppForm>
      <form.Form className="flex max-w-[520px] flex-col gap-4">
        {!lockHost ? (
          <form.AppField name="host">
            {() => (
              <SignatureField label="Domain" placeholder="store.example.com" />
            )}
          </form.AppField>
        ) : null}
        <form.AppField name="signatureInput">
          {() => (
            <SignatureField
              label="Signature-Input"
              secret
              placeholder="sig1=(...);expires=..."
            />
          )}
        </form.AppField>
        <form.AppField name="signature">
          {() => (
            <SignatureField
              label="Signature"
              secret
              placeholder="sig1=:...:"
              hint="Shopify also shows a Signature-Agent value. You don't need to paste it: OpenSEO sends it with every request."
            />
          )}
        </form.AppField>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <div>
              <button
                type="submit"
                className="o-btn o-btn-primary o-sm"
                disabled={!projectId || isSubmitting}
              >
                {isSubmitting ? <Spinner size="xs" /> : null}
                Save signature
              </button>
            </div>
          )}
        </form.Subscribe>
      </form.Form>
    </form.AppForm>
  );
}

/** A label, an Optic text field, then its hint or error 10px below. */
function SignatureField({
  label,
  placeholder,
  hint,
  secret = false,
}: {
  label: string;
  placeholder: string;
  hint?: string;
  secret?: boolean;
}) {
  const field = useFieldContext<string>();
  const id = useId();
  const error = getFieldError(field.state.meta.errors);
  const noteId = error || hint ? `${id}-note` : undefined;
  return (
    <div className="flex flex-col">
      <label
        htmlFor={id}
        className="pb-1.5 text-[13px] leading-5 font-medium text-(--o-ink)"
      >
        {label}
      </label>
      <span
        className="o-field"
        style={
          error ? { boxShadow: "inset 0 0 0 1px var(--o-bad)" } : undefined
        }
      >
        <input
          id={id}
          name={field.name}
          type={secret ? "password" : "text"}
          autoComplete="off"
          spellCheck={false}
          data-ph-mask={secret ? true : undefined}
          required
          // Inline: the field's own rule resets the font.
          style={{ fontFamily: "ui-monospace, 'SF Mono', Menlo, monospace" }}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={noteId}
          value={field.state.value}
          onBlur={field.handleBlur}
          onChange={(event) => field.handleChange(event.target.value)}
        />
      </span>
      {error ? (
        <p
          id={noteId}
          role="alert"
          className="pt-2.5 pl-2.5 text-xs leading-4 text-(--o-bad)"
        >
          {error}
        </p>
      ) : hint ? (
        <p
          id={noteId}
          className="pt-2.5 pl-2.5 text-xs leading-4 text-(--o-ink-2)"
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
}
