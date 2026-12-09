import { useId } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { z } from "zod";
import { revalidateLogic } from "@tanstack/react-form";
import { useAppForm } from "@/client/components/form/useAppForm";
import { useFieldContext } from "@/client/components/form/formContext";
import { Seg, Spinner } from "@/client/components/optic";
import { getFieldError } from "@/client/lib/forms";
import { useAuditCapabilities } from "@/client/features/audit/shared";
import { isEveryAppClientAuthMode } from "@/lib/auth-mode";
import { saveCrawlerCredential } from "@/serverFunctions/crawlerAccess";
import {
  CLOUDFLARE_CLIENT_ID_SUFFIX_MESSAGE,
  isCrawlerAccessExpired,
  parseSignatureExpiry,
  type CrawlerAccessProvider,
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

// The form holds both providers' fields; each branch validates its own.
const formFields = z.object({
  host: z.string().trim().min(1, "Enter a domain."),
  signatureInput: z.string(),
  signature: z.string(),
  clientId: z.string(),
  clientSecret: z.string(),
});

const credentialSchema = z.discriminatedUnion("provider", [
  formFields.extend({
    provider: z.literal("shopify"),
    signatureInput: z
      .string()
      .trim()
      .min(1, "Enter Signature-Input.")
      .refine(
        (value) => !isCrawlerAccessExpired(parseSignatureExpiry(value)),
        "This signature has already expired. Create a new one in Shopify admin.",
      ),
    signature: z.string().trim().min(1, "Enter Signature."),
  }),
  formFields.extend({
    provider: z.literal("cloudflare_access"),
    clientId: z
      .string()
      .trim()
      .min(1, "Enter the Client ID.")
      .refine(
        (value) => value.endsWith(".access"),
        CLOUDFLARE_CLIENT_ID_SUFFIX_MESSAGE,
      ),
    clientSecret: z.string().trim().min(1, "Enter the Client Secret."),
  }),
]);

type CredentialValues = z.infer<typeof formFields> & {
  provider: CrawlerAccessProvider;
};

const providerItems = [
  { value: "shopify", label: "Shopify signature" },
  { value: "cloudflare_access", label: "Cloudflare Access token" },
] as const;

const emptySecrets = {
  signatureInput: "",
  signature: "",
  clientId: "",
  clientSecret: "",
};

/**
 * The values a site owner copies out of Shopify admin or Cloudflare Zero
 * Trust. Shopify's `Signature-Agent` is a constant we add ourselves, so it is
 * not asked for here.
 */
export function CrawlerAccessForm({
  projectId,
  initialHost,
  lockHost = false,
  provider,
  onSaved,
}: {
  /** The project (website) the credential is stored on. */
  projectId: string;
  initialHost: string;
  lockHost?: boolean;
  /** Fixes the credential type. Without it the user picks one. */
  provider?: CrawlerAccessProvider;
  onSaved?: () => void;
}) {
  const queryClient = useQueryClient();

  const saveMutation = useMutation({
    mutationKey: saveCrawlerCredentialMutationKey,
    // Only the chosen provider's values leave the browser.
    mutationFn: (values: CredentialValues) =>
      saveCrawlerCredential({
        data:
          values.provider === "shopify"
            ? {
                projectId,
                provider: values.provider,
                host: values.host,
                signatureInput: values.signatureInput,
                signature: values.signature,
              }
            : {
                projectId,
                provider: values.provider,
                host: values.host,
                clientId: values.clientId,
                clientSecret: values.clientSecret,
              },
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
    defaultValues: {
      provider: provider ?? ("shopify" as CrawlerAccessProvider),
      host: initialHost,
      ...emptySecrets,
    },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: credentialSchema },
    onSubmit: async ({ value, formApi }) => {
      const result = await saveMutation.mutateAsync(value);
      if ("problem" in result) {
        const { problem } = result;
        formApi.setErrorMap({
          onSubmit: {
            fields:
              problem.reason === "access_denied"
                ? {
                    clientId: `Cloudflare Access sent this token to its login page on ${problem.host}. Check that a Service Auth policy includes it and that both values were copied in full.`,
                  }
                : {
                    signatureInput:
                      problem.reason === "wrong_domain"
                        ? `This signature was created for ${problem.signedHost}, not ${problem.host}. In Shopify admin, create a signature for ${problem.host}.`
                        : `Shopify won't accept this signature for ${problem.host}. Check that you created it for ${problem.host} and copied both values in full.`,
                  },
          },
        });
        return;
      }
      formApi.reset({ ...value, ...emptySecrets });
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
        {!provider ? (
          <form.Field name="provider">
            {(field) => (
              <Seg
                label="Credential type"
                size="sm"
                value={field.state.value}
                onChange={(value) => field.handleChange(value)}
                options={[...providerItems]}
              />
            )}
          </form.Field>
        ) : null}
        {!lockHost ? (
          <form.AppField name="host">
            {() => (
              <SignatureField label="Domain" placeholder="store.example.com" />
            )}
          </form.AppField>
        ) : null}
        <form.Subscribe selector={(state) => state.values.provider}>
          {(selected) =>
            selected === "cloudflare_access" ? (
              <>
                <form.AppField name="clientId">
                  {() => (
                    <SignatureField label="Client ID" placeholder="….access" />
                  )}
                </form.AppField>
                <form.AppField name="clientSecret">
                  {() => (
                    <SignatureField
                      label="Client Secret"
                      secret
                      placeholder=""
                      hint="The token must be included in an Access policy whose action is Service Auth."
                    />
                  )}
                </form.AppField>
              </>
            ) : (
              <>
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
              </>
            )
          }
        </form.Subscribe>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <div>
              <button
                type="submit"
                className="o-btn o-btn-primary o-sm"
                disabled={!projectId || isSubmitting}
              >
                {isSubmitting ? <Spinner size="xs" /> : null}
                Save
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
