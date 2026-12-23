import { useMutation } from "@tanstack/react-query";
import { revalidateLogic } from "@tanstack/react-form";
import { useId } from "react";
import { z } from "zod";
import { Btn } from "@/client/components/optic";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Row, Section } from "@/client/features/settings/optic/layout";
import { getFieldError } from "@/client/lib/forms";
import { NAME_MAX_LENGTH } from "@/lib/auth-options";

/** A settings section with one Name field and its save button: the
 *  organization's name and the person's own. */
export function NameSection({
  title,
  description,
  name,
  schema,
  onSave,
}: {
  title: string;
  /** What the name is used for, under its label. */
  description?: string;
  name: string;
  schema: z.ZodType<string, string>;
  onSave: (name: string) => Promise<void>;
}) {
  const nameId = useId();
  // A mutation, so a failed save shows the app-wide error toast.
  const renameMutation = useMutation({ mutationFn: onSave });

  const form = useAppForm({
    defaultValues: { name },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: z.object({ name: schema }) },
    onSubmit: async ({ value, formApi }) => {
      const trimmed = value.name.trim();
      await renameMutation.mutateAsync(trimmed);
      // The saved name is the new baseline, so Save disables again. An edit
      // made while the save ran replaces the values object and is kept.
      if (formApi.state.values === value) formApi.reset({ name: trimmed });
    },
  });

  return (
    <form.AppForm>
      <form.Form>
        <Section
          title={title}
          footer={
            <form.Subscribe
              selector={(state) => [state.isDefaultValue, state.isSubmitting]}
            >
              {([isDefaultValue, isSubmitting]) => (
                <Btn
                  type="submit"
                  variant="primary"
                  disabled={isDefaultValue}
                  pending={isSubmitting}
                >
                  Save changes
                </Btn>
              )}
            </form.Subscribe>
          }
        >
          <form.Field name="name">
            {(field) => {
              const error = getFieldError(field.state.meta.errors);
              return (
                <Row
                  field
                  label="Name"
                  description={description}
                  htmlFor={nameId}
                  error={error}
                  hintId={`${nameId}-hint`}
                >
                  <input
                    id={nameId}
                    className="o-input"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                    maxLength={NAME_MAX_LENGTH}
                    required
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${nameId}-hint` : undefined}
                  />
                </Row>
              );
            }}
          </form.Field>
        </Section>
      </form.Form>
    </form.AppForm>
  );
}
