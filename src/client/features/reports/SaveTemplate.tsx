import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Btn, GlassDialog } from "@/client/components/optic";
import { Input } from "@/client/components/ui/input";
import { saveReportTemplate } from "@/serverFunctions/reportTemplates";
import { reportTitle } from "./reportTypes";
import { REPORT_TEMPLATE_MAX_NAME_CHARS } from "@/types/schemas/report-templates";
import type { ReportSetup } from "@/types/schemas/reportRuns";
import { reportTemplatesQueryKey } from "./shared";

export function SaveTemplate({
  projectId,
  setup,
  onSaved,
  onClose,
}: {
  projectId: string;
  setup: ReportSetup;
  onSaved: (templateId: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const client = useQueryClient();
  const [name, setName] = useState("");
  const save = useMutation({
    meta: { errorToast: false },
    mutationFn: async () => {
      const result = await saveReportTemplate({
        data: {
          projectId,
          name: name.trim(),
          description: reportTitle(setup.skill),
          skill: setup.skill,
          instructions: setup.guidance.trim(),
        },
      });
      if (!result.ok) throw new Error(result.message);
      return result.templateId;
    },
    onSuccess: async (templateId) => {
      await client.invalidateQueries({
        queryKey: reportTemplatesQueryKey(projectId),
      });
      toast.success("Template saved");
      onSaved(templateId);
      onClose();
    },
  });

  return (
    <GlassDialog
      title="Save as template"
      onClose={onClose}
      busy={save.isPending}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim() && !save.isPending) save.mutate();
        }}
      >
        <div className="o-rp-field">
          <label htmlFor={id}>Template name</label>
          <Input
            id={id}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Monthly client update"
            required
            maxLength={REPORT_TEMPLATE_MAX_NAME_CHARS}
          />
        </div>
        <p className="o-dialog-body">
          Anyone who works in this project can reuse these instructions.
        </p>
        {save.error && (
          <p role="alert" className="o-rp-error">
            {save.error.message}
          </p>
        )}
        <div className="o-dialog-actions">
          <Btn variant="quiet" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Btn>
          <Btn
            type="submit"
            variant="primary"
            pending={save.isPending}
            disabled={!name.trim()}
          >
            Save template
          </Btn>
        </div>
      </form>
    </GlassDialog>
  );
}
