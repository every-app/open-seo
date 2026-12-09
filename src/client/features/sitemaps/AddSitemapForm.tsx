import { revalidateLogic } from "@tanstack/react-form";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";

const addSchema = z.object({
  url: z
    .string()
    .trim()
    .url("Enter the sitemap's full URL.")
    .startsWith("https://", "Sitemaps must use https."),
});

export function AddSitemapForm({ onAdd }: { onAdd: (url: string) => void }) {
  const form = useAppForm({
    defaultValues: { url: "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: addSchema },
    onSubmit: ({ value, formApi }) => {
      onAdd(value.url.trim());
      formApi.reset();
    },
  });
  return (
    <form.AppForm>
      <form.Form className="fk-ix-add">
        <div>
          <form.AppField name="url">
            {(field) => (
              <field.TextField
                label="Add a sitemap"
                placeholder="https://example.com/sitemap-news.xml"
                className="font-mono text-xs"
              />
            )}
          </form.AppField>
        </div>
        <form.SubmitButton variant="secondary">Add</form.SubmitButton>
      </form.Form>
    </form.AppForm>
  );
}
