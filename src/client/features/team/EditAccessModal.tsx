import { useMutation } from "@tanstack/react-query";
import { revalidateLogic } from "@tanstack/react-form";
import { toast } from "sonner";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn, GlassDialog } from "@/client/components/optic";
import {
  ProjectAccessPicker,
  projectAccessSchema,
} from "@/client/features/team/ProjectAccessPicker";
import type { Member } from "@/client/features/team/TeamTableRows";
import { captureClientEvent } from "@/client/lib/posthog";
import { setMemberAccess } from "@/serverFunctions/organization";

export function EditAccessModal({
  member,
  onClose,
  onSaved,
}: {
  member: Member;
  onClose: () => void;
  onSaved: () => void;
}) {
  const saveMutation = useMutation({
    mutationFn: (projectIds: string[] | null) =>
      setMemberAccess({ data: { memberId: member.id, projectIds } }),
    onSuccess: () => {
      captureClientEvent("team:member_access_change");
      toast.success("Access updated");
      onSaved();
      onClose();
    },
  });

  const form = useAppForm({
    defaultValues: { projectIds: member.projectIds },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: z.object({ projectIds: projectAccessSchema }) },
    onSubmit: ({ value }) => saveMutation.mutateAsync(value.projectIds),
  });

  return (
    <GlassDialog
      title="Edit access"
      description={
        <span data-ph-mask>{member.user.name || member.user.email}</span>
      }
      busy={saveMutation.isPending}
      onClose={onClose}
    >
      <form.AppForm>
        <form.Form>
          <form.Field name="projectIds">
            {(field) => (
              <ProjectAccessPicker
                value={field.state.value}
                onChange={field.handleChange}
              />
            )}
          </form.Field>
          <div className="o-dialog-actions">
            <Btn
              variant="quiet"
              onClick={onClose}
              disabled={saveMutation.isPending}
            >
              Cancel
            </Btn>
            <form.Subscribe
              selector={(state) => [
                state.values.projectIds?.length === 0,
                state.isSubmitting,
              ]}
            >
              {([noProjectsPicked, isSubmitting]) => (
                <Btn
                  type="submit"
                  variant="primary"
                  disabled={noProjectsPicked}
                  pending={isSubmitting}
                >
                  Save
                </Btn>
              )}
            </form.Subscribe>
          </div>
        </form.Form>
      </form.AppForm>
    </GlassDialog>
  );
}
