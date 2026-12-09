import { useMutation, useQueryClient } from "@tanstack/react-query";
import { revalidateLogic } from "@tanstack/react-form";
import { useId } from "react";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Switch } from "@/client/components/optic";
import { Note, Section } from "@/client/features/settings/optic/layout";
import { submitUrlsForIndexing } from "@/serverFunctions/indexing";
import {
  INDEXING_CHANNEL_CHOICES,
  MAX_SUBMIT_URLS,
} from "@/types/schemas/indexing";
import { indexingQueryKeys, summarizeCounts } from "./indexingShared";

type ChannelChoice = (typeof INDEXING_CHANNEL_CHOICES)[number];

const CHANNEL_ITEMS: { value: ChannelChoice; label: string }[] = [
  { value: "auto", label: "Automatic" },
  { value: "indexnow", label: "IndexNow" },
  { value: "bing_api", label: "Bing URL submission API" },
];

const splitUrls = (text: string) =>
  text
    .split(/\s+/)
    .map((url) => url.trim())
    .filter(Boolean);

const formSchema = z.object({
  urls: z
    .string()
    .refine((text) => splitUrls(text).length > 0, "Paste at least one URL.")
    .refine(
      (text) => splitUrls(text).length <= MAX_SUBMIT_URLS,
      `At most ${MAX_SUBMIT_URLS.toLocaleString()} URLs at once.`,
    ),
  channel: z.enum(INDEXING_CHANNEL_CHOICES),
  force: z.boolean(),
});

export function SubmitUrlsCard({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const forceId = useId();
  const submit = useMutation({
    mutationFn: (value: z.infer<typeof formSchema>) =>
      submitUrlsForIndexing({
        data: {
          projectId,
          urls: splitUrls(value.urls),
          channel: value.channel,
          force: value.force,
        },
      }),
    onSuccess: () =>
      void queryClient.invalidateQueries({
        queryKey: indexingQueryKeys.all(projectId),
      }),
  });

  const form = useAppForm({
    defaultValues: {
      urls: "",
      channel: "auto" as ChannelChoice,
      force: false,
    },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: formSchema },
    onSubmit: async ({ value }) => {
      await submit.mutateAsync(value);
    },
  });

  const result = submit.data;

  return (
    <Section
      title="Submit URLs"
      description={
        <>
          One URL per line. &quot;Received&quot; means the engine got the
          notice, not that the page is indexed.
        </>
      }
    >
      <div className="fk-ix-body">
        <form.AppForm>
          <form.Form className="space-y-3">
            <form.AppField name="urls">
              {(field) => (
                <field.TextareaField
                  label="URLs"
                  rows={5}
                  className="font-mono text-xs"
                  placeholder="https://example.com/new-page"
                />
              )}
            </form.AppField>
            <form.AppField name="channel">
              {(field) => (
                <field.SelectField label="Channel" items={CHANNEL_ITEMS} />
              )}
            </form.AppField>
            <form.Field name="force">
              {(field) => (
                <div className="o-toggle-row fk-ix-toggle">
                  <span>
                    <b id={`${forceId}-label`}>
                      Send again even if sent recently
                    </b>
                    <small id={`${forceId}-help`}>
                      Ignore the dedupe window.
                    </small>
                  </span>
                  <Switch
                    id={forceId}
                    aria-labelledby={`${forceId}-label`}
                    aria-describedby={`${forceId}-help`}
                    checked={field.state.value}
                    onCheckedChange={(checked) => field.handleChange(checked)}
                  />
                </div>
              )}
            </form.Field>
            <form.SubmitButton size="sm">Submit</form.SubmitButton>
          </form.Form>
        </form.AppForm>

        {result?.problem ? (
          <Note tone="warn">{result.problem}</Note>
        ) : result ? (
          <Note tone={result.results.length > 0 ? "ok" : "info"}>
            <p>
              {result.results.length > 0
                ? `${summarizeCounts(result.counts)}${result.channel ? ` via ${result.channel === "indexnow" ? "IndexNow" : "Bing API"}` : ""}`
                : "No URL on this project's site to send."}
            </p>
            {result.dropped.length > 0 && (
              <p className="break-words">
                Left out {result.dropped.length}:{" "}
                {result.dropped
                  .slice(0, 3)
                  .map((entry) => `${entry.url} (${entry.reason})`)
                  .join(", ")}
                {result.dropped.length > 3 ? "…" : ""}
              </p>
            )}
          </Note>
        ) : null}
      </div>
    </Section>
  );
}
