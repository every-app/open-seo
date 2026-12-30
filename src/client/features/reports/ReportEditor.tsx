import { useId, useState, type ReactNode } from "react";
import { skipToken, useQuery } from "@tanstack/react-query";
import { Btn, GlassDialog, Spinner } from "@/client/components/optic";
import { Textarea } from "@/client/components/ui/textarea";
import { getReportSetup } from "@/serverFunctions/reports";
import { listReportTemplates } from "@/serverFunctions/reportTemplates";
import { ReportMasthead } from "@/shared/ReportMasthead";
import {
  REPORT_TEMPLATE_MAX_INSTRUCTIONS_CHARS,
  type ReportTemplate,
} from "@/types/schemas/report-templates";
import type { ReportBranding } from "@/types/schemas/reportBranding";
import {
  reportSkillSchema,
  type ReportChoice,
  type ReportSetup,
  type ReportSkill,
} from "@/types/schemas/reportRuns";
import { ReportSelect } from "./ReportSelect";
import { reportTitle, reportTypeItems } from "./reportTypes";
import { SaveTemplate } from "./SaveTemplate";
import { brandingQuery, reportTemplatesQueryKey } from "./shared";

type Props = {
  projectId: string;
  domain: string;
  skill: ReportSkill;
  templateId?: string;
  fromReport?: string;
  label: string;
  note: ReactNode;
  pending?: boolean;
  disabled?: boolean;
  onClose: () => void;
  onGenerate: (choice: ReportChoice) => void;
};

export function ReportEditor(props: Props) {
  const { projectId, fromReport, onClose } = props;
  const templates = useQuery({
    queryKey: reportTemplatesQueryKey(projectId),
    queryFn: () => listReportTemplates({ data: { projectId } }),
    staleTime: 0,
  });
  const branding = useQuery(brandingQuery(projectId));
  const saved = useQuery({
    queryKey: ["report-setup", projectId, fromReport],
    queryFn: fromReport
      ? () => getReportSetup({ data: { projectId, reportId: fromReport } })
      : skipToken,
    gcTime: 0,
  });
  const failed = [templates, branding, saved].find((query) => query.isError);
  if (
    failed ||
    !templates.data ||
    branding.data === undefined ||
    (fromReport && saved.isPending)
  ) {
    return (
      <GlassDialog title="Customize report" closeButton onClose={onClose}>
        {failed ? (
          <div role="alert">
            Couldn’t load the report settings.{" "}
            <Btn size="sm" onClick={() => void failed.refetch()}>
              Try again
            </Btn>
          </div>
        ) : (
          <Spinner label="Loading report settings" />
        )}
      </GlassDialog>
    );
  }
  return (
    <Editor
      key={projectId}
      {...props}
      initial={saved.data ?? undefined}
      brand={branding.data}
      templates={templates.data.templates}
    />
  );
}

function Editor({
  projectId,
  domain,
  skill: initialSkill,
  templateId,
  fromReport,
  initial,
  brand,
  templates,
  onClose,
  onGenerate,
  label,
  note,
  pending,
  disabled,
}: Props & {
  initial?: ReportSetup;
  brand: ReportBranding | null;
  templates: ReportTemplate[];
}) {
  const id = useId();
  const [saving, setSaving] = useState(false);
  const [skill, setSkill] = useState(initialSkill);
  const saved = initial?.skill === skill ? initial : undefined;
  const applicable = templates.filter((t) => !t.skill || t.skill === skill);
  const [selected, setSelected] = useState(
    saved ? "saved" : (templateId ?? ""),
  );
  const [editedGuidance, setEditedGuidance] = useState<string>();
  const activeSetup = selected === "saved" ? saved : undefined;
  const template = applicable.find(
    (t) => t.id === (activeSetup ? templateId : selected),
  );
  const guidance =
    editedGuidance ?? activeSetup?.guidance ?? template?.instructions ?? "";
  const choice = { skill, guidance, templateId: template?.id };
  return (
    <>
      <GlassDialog
        title="Customize report"
        description={
          fromReport
            ? "Generate a new private report. The original and its share link stay unchanged."
            : `Use the default report for ${domain} or tell the agent what to change.`
        }
        className="o-area-reports-pop"
        size="wide"
        closeButton
        onClose={onClose}
        busy={pending}
        note={note}
        actions={
          <>
            <Btn
              disabled={pending || !guidance.trim()}
              onClick={() => setSaving(true)}
            >
              Save as template
            </Btn>
            <Btn
              variant="primary"
              pending={pending}
              disabled={disabled}
              onClick={() => onGenerate(choice)}
            >
              {label}
            </Btn>
          </>
        }
      >
        <div className="o-rp-editor">
          <div className="o-rp-controls">
            <ReportSelect
              label="Report type"
              value={skill}
              items={reportTypeItems}
              onChange={(value) => {
                setSkill(reportSkillSchema.parse(value));
                // Only a template for all report types can carry over.
                if (activeSetup || template?.skill !== null) setSelected("");
              }}
            />
            {applicable.length > 0 && (
              <ReportSelect
                label="Start from template"
                value={activeSetup ? "saved" : (template?.id ?? "")}
                items={[
                  ...(saved
                    ? [{ value: "saved", label: "Saved report settings" }]
                    : []),
                  { value: "", label: "Default" },
                  ...applicable.map((t) => ({ value: t.id, label: t.name })),
                ]}
                onChange={(value) => {
                  setSelected(value);
                  setEditedGuidance(undefined);
                }}
              />
            )}
            <div className="o-rp-field">
              <label htmlFor={id}>Custom instructions (optional)</label>
              <Textarea
                id={id}
                rows={6}
                maxLength={REPORT_TEMPLATE_MAX_INSTRUCTIONS_CHARS}
                value={guidance}
                onChange={(event) => setEditedGuidance(event.target.value)}
                placeholder="Write for the owner. Focus on fixes a small team can make this month."
              />
            </div>
          </div>
          <aside className="o-rp-paper" aria-label="Branding preview">
            {brand && <ReportMasthead brand={brand} />}
            <h3>{reportTitle(skill)}</h3>
            <p>{domain}</p>
            <small>
              {brand?.whiteLabel
                ? `Prepared by ${brand.name}`
                : "Prepared with OpenSEO"}
            </small>
          </aside>
        </div>
      </GlassDialog>
      {saving && (
        <SaveTemplate
          projectId={projectId}
          setup={choice}
          onClose={() => setSaving(false)}
          onSaved={setSelected}
        />
      )}
    </>
  );
}
