import { z } from "zod";
import { reportSkillSchema } from "@/types/schemas/reportRuns";
import { ReportTemplateService } from "@/server/features/reports/services/ReportTemplateService";
import { captureServerEvent } from "@/server/lib/posthog";
import { runAfterResponse } from "@/server/lib/background";
import { DEFAULT_CLIENT_LABEL } from "@/server/mcp/client-label";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse, truncatePreview } from "@/server/mcp/formatters";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import { buildDashboardUrl } from "@/server/mcp/urls";
import { formatCount } from "@/shared/format";
import {
  REPORT_TEMPLATE_MAX_DESCRIPTION_CHARS,
  REPORT_TEMPLATE_MAX_INSTRUCTIONS_CHARS,
  REPORT_TEMPLATE_MAX_NAME_CHARS,
} from "@/types/schemas/report-templates";

// Report-template tools are free (they touch only the app DB), all
// wrapped in withMcpProjectAuth, and all scoped to the authorized project — a
// template id from another project never resolves.

const templatesPath = (projectId: string) =>
  `/p/${projectId}/reports/templates`;

// ------------------------------------------------- list_report_templates

const listInputSchema = { projectId: projectIdSchema } as const;

const listOutputSchema = z.looseObject({
  templates: z.array(looseObjectOutputSchema),
  remaining: z.number(),
  ...optionalMetaOutputSchema,
});

export const listReportTemplatesTool = {
  name: "list_report_templates",
  config: {
    title: "List report templates",
    description:
      "List a project's report templates. A template is a reusable brief. Use the selected skill's default structure unless the instructions override it. Keep the evidence, safety and HTML requirements. Read one only when the user names it or asks for the kind of report it describes; a plain skill run uses the skill's own format. Uses no credits. Pass the id of a template you followed to save_report as templateId; to add or edit one, use save_report_template.",
    inputSchema: listInputSchema,
    outputSchema: listOutputSchema,
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof listInputSchema>>, context) => {
      const { templates, remaining } =
        await ReportTemplateService.listReportTemplates(args.projectId);

      const blocks = templates.map((template) =>
        [
          `${template.id}  ${template.name}`,
          ...(template.skill ? [`  Report type: ${template.skill}`] : []),
          `  ${template.description}`,
          "",
          template.instructions,
        ].join("\n"),
      );

      return mcpResponse({
        text:
          templates.length > 0
            ? blocks.join("\n\n---\n\n")
            : "This project has no report templates. Reports use the running skill's own format.",
        meta: buildProjectMeta(
          context,
          args.projectId,
          templatesPath(args.projectId),
        ),
        structuredContent: {
          templates: templates.map((template) => ({
            id: template.id,
            name: template.name,
            description: template.description,
            skill: template.skill,
            instructionsPreview: truncatePreview(template.instructions),
            updatedAt: template.updatedAt,
          })),
          remaining,
        },
      });
    },
  ),
};

// ------------------------------------------------- save_report_template

const saveInputSchema = {
  projectId: projectIdSchema,
  templateId: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Omit to create a new template. Pass an id from list_report_templates to replace that template's name, description and instructions in place.",
    ),
  name: z
    .string()
    .min(1)
    .describe(
      `What the user will ask for by name, e.g. "Client-ready audit summary". Max ${REPORT_TEMPLATE_MAX_NAME_CHARS} characters.`,
    ),
  description: z
    .string()
    .min(1)
    .describe(
      `One line saying when to use this template. Agents read this to decide whether it applies, so name the occasion, not the format. Max ${REPORT_TEMPLATE_MAX_DESCRIPTION_CHARS} characters.`,
    ),
  skill: reportSkillSchema
    .nullish()
    .describe(
      "Limit the template to this report type. Omit to keep the existing type on edits. Use null for a brief that works across report types.",
    ),
  instructions: z
    .string()
    .min(1)
    .describe(
      `Markdown, max ${formatCount(REPORT_TEMPLATE_MAX_INSTRUCTIONS_CHARS)} characters. Describe the audience, focus, style or desired structure. Evidence, safety and HTML requirements always apply.`,
    ),
} as const;

const saveOutputSchema = z.looseObject({
  templateId: z.string(),
  name: z.string(),
  created: z.boolean(),
  url: z.string(),
  ...optionalMetaOutputSchema,
});

export const saveReportTemplateTool = {
  name: "save_report_template",
  config: {
    title: "Save report template",
    description:
      "Save a reusable report brief to a project as a template. Do this only when the user asks for a template or agrees to one; a one-off report needs no template. Call list_report_templates first and pass the matching templateId to edit an existing template rather than creating a near-duplicate; a name already used in the project is refused. Uses no credits.",
    inputSchema: saveInputSchema,
    outputSchema: saveOutputSchema,
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      // A save with a templateId overwrites the stored brief.
      destructiveHint: true,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof saveInputSchema>>, context) => {
      const { templateId, name, created } =
        await ReportTemplateService.saveReportTemplate({
          projectId: args.projectId,
          templateId: args.templateId,
          name: args.name,
          description: args.description,
          instructions: args.instructions,
          skill: args.skill,
          createdBy: context.auth.clientLabel ?? DEFAULT_CLIENT_LABEL,
          createdByUserId: context.auth.userId,
        });

      const path = templatesPath(args.projectId);
      const url = buildDashboardUrl(context.baseUrl, path);

      await runAfterResponse(
        captureServerEvent({
          distinctId: context.auth.userId,
          event: "report_template:saved",
          organizationId: context.auth.organizationId,
          properties: {
            project_id: args.projectId,
            is_update: !created,
            source: "mcp",
          },
        }),
      );

      return mcpResponse({
        text: `${created ? "Saved" : "Updated"} report template "${name}" (id ${templateId}) in this project. Pass templateId: "${templateId}" to save_report when you write a report from it. Manage templates at ${url}.`,
        meta: buildProjectMeta(context, args.projectId, path),
        structuredContent: { templateId, name, created, url },
      });
    },
  ),
};

const deleteInputSchema = {
  projectId: projectIdSchema,
  templateId: z
    .string()
    .min(1)
    .describe("Template id from list_report_templates."),
} as const;

export const deleteReportTemplateTool = {
  name: "delete_report_template",
  config: {
    title: "Delete report template",
    description:
      "Permanently delete one reusable report template from a project. Existing saved reports are kept. Uses no credits. Call list_report_templates to find its templateId.",
    inputSchema: deleteInputSchema,
    outputSchema: z.looseObject({
      templateId: z.string(),
      deleted: z.literal(true),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: true,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof deleteInputSchema>>, context) => {
      await ReportTemplateService.deleteReportTemplate(
        args.projectId,
        args.templateId,
      );
      return mcpResponse({
        text: `Deleted report template ${args.templateId}. Existing reports are kept.`,
        meta: buildProjectMeta(
          context,
          args.projectId,
          templatesPath(args.projectId),
        ),
        structuredContent: {
          templateId: args.templateId,
          deleted: true as const,
        },
      });
    },
  ),
};
