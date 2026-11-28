import { useMutation } from "@tanstack/react-query";
import { revalidateLogic } from "@tanstack/react-form";
import { toast } from "sonner";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Button } from "@/client/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/client/components/ui/dialog";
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
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saveMutation.isPending) onClose();
      }}
    >
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <form.AppForm>
          <form.Form className="flex min-w-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Edit access</DialogTitle>
              <DialogDescription data-ph-mask>
                {member.user.name || member.user.email}
              </DialogDescription>
            </DialogHeader>
            <form.Field name="projectIds">
              {(field) => (
                <ProjectAccessPicker
                  value={field.state.value}
                  onChange={field.handleChange}
                />
              )}
            </form.Field>
            <DialogFooter>
              <Button
                variant="ghost"
                onClick={onClose}
                disabled={saveMutation.isPending}
              >
                Cancel
              </Button>
              <form.Subscribe
                selector={(state) => state.values.projectIds?.length === 0}
              >
                {(noProjectsPicked) => (
                  <form.SubmitButton disabled={noProjectsPicked}>
                    Save
                  </form.SubmitButton>
                )}
              </form.Subscribe>
            </DialogFooter>
          </form.Form>
        </form.AppForm>
      </DialogContent>
    </Dialog>
  );
}
