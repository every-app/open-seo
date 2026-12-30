import { omit } from "remeda";
import { z } from "zod";
import { ReportService } from "@/server/features/reports/services/ReportService";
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
import { reportShareUrl } from "@/server/mcp/tools/report-sharing-tools";
import { REPORT_FORMAT_POINTER } from "@/server/mcp/tools/get-report-format";
import { buildDashboardUrl } from "@/server/mcp/urls";
import { formatCount } from "@/shared/format";
import {
  REPORT_DEFAULT_LIST_LIMIT,
  REPORT_MAX_HTML_BYTES,
  REPORT_MAX_LIST_LIMIT,
  REPORT_MAX_SKILL_CHARS,
  REPORT_MAX_SUMMARY_CHARS,
  REPORT_MAX_TITLE_CHARS,
  type ReportMetadata,
} from "@/types/schemas/reports";

// Report tools use only the app DB and authorize the project before access.
// Reads/saves link to the report; deletion links back to the report list.

const reportPath = (projectId: string, reportId: string) =>
  `/p/${projectId}/reports/${reportId}`;

// Small reports are real (a one-page summary is a few hundred bytes), and
// rounding those to "0 KB" reads like a failed save.
const size = (bytes: number) =>
  bytes < 1000
    ? `${formatCount(bytes)} bytes`
    : `${formatCount(Math.round(bytes / 1000))} KB`;

// Keep raw tokens out of metadata and bulk lists. Single-report tools return
// the public URL explicitly when sharing is enabled. The format flag is for
// the report page; save_report already tells the agent.
const forAgent = (report: ReportMetadata) =>
  omit(report, ["shareToken", "sharedAt", "skillsOutdated"]);

const metaLine = (
  report: Pick<
    ReportMetadata,
    "skill" | "createdBy" | "updatedAt" | "sizeBytes"
  >,
) =>
  [
    report.skill ?? "no skill",
    report.createdBy,
    `updated ${report.updatedAt.slice(0, 10)}`,
    size(report.sizeBytes),
  ].join(" · ");

// Old skill copies carry a report format that predates get_report_format
// (ReportService detects it, and leaves out ChatGPT, whose users cannot update
// its skills). The line is for the person, who is the only one who can update
// the skills, so it comes first and is written to be passed on as is.
const OUT_OF_DATE_SKILLS_NOTICE =
  'Start your reply to the user with this line, as written: "Your installed OpenSEO skills are out of date, so this report used an older format. Update them: https://openseo.so/docs/agent-setup#update-your-skills"';

// ---------------------------------------------------------------- save_report

const saveInputSchema = {
  projectId: projectIdSchema,
  title: z
    .string()
    .min(1)
    .describe(
      `Report type, then its subject when it has one, e.g. "Keyword research: self-hosted apps" or just "SEO audit". No date, unless list_reports shows the title is taken by an earlier report that this one does not replace: then add the month, e.g. "SEO audit, December 2026". Omit the project's website; include the subject's bare hostname only when it differs from the project website or the project has no website. Use the same title in the HTML title and h1. Never a generic label like "SEO report". Max ${REPORT_MAX_TITLE_CHARS} characters.`,
    ),
  summary: z
    .string()
    .min(1)
    .describe(
      `Markdown, under ${formatCount(REPORT_MAX_SUMMARY_CHARS)} characters: the verdict, the single top action, and the key numbers. This is what list_reports returns and what you or another agent read instead of the HTML.`,
    ),
  html: z
    .string()
    .min(1)
    .describe(
      `The complete self-contained HTML document. Inline all CSS; no external requests of any kind (no CDNs, no web fonts, no images by URL, no fetch) — they are blocked when the report renders, and scripts are blocked too. No backticks and no \${ anywhere, including inside CSS content strings: some clients (Codex) pass this argument through a JavaScript template literal and either sequence corrupts the document. It must be a whole document, ending in </html>: a save that stops mid-document is refused, because there is no version history to fall back on. Aim under 80 KB so the report can be read back whole in one call; the hard limit is ${formatCount(REPORT_MAX_HTML_BYTES)} bytes. Start from the starter page that get_report_format returns.`,
    ),
  reportId: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Omit to create a new report. Pass an id from list_reports to replace that report in place — there is no version history and the old content is gone.",
    ),
  skill: z
    .string()
    .max(REPORT_MAX_SKILL_CHARS)
    .optional()
    .describe(
      'The slug of the skill that produced this report — the name of the SKILL.md you are running, e.g. "seo-audit". The report list keys on it, so a save without it shows "—".',
    ),
  templateId: z
    .string()
    .min(1)
    .optional()
    .describe(
      "The id of the report template you followed, from list_report_templates or the project context. Pass it only when you actually followed that template; it is what the report list and the report page show instead of the skill slug.",
    ),
} as const;

const saveOutputSchema = z.looseObject({
  reportId: z.string(),
  title: z.string(),
  created: z.boolean(),
  htmlBytes: z.number(),
  url: z.string(),
  ...optionalMetaOutputSchema,
});

export const saveReportTool = {
  name: "save_report",
  config: {
    title: "Save report",
    description:
      "Save a finished HTML report, written in the format get_report_format returns, to a project, where anyone in the workspace can read and print it. Check the project's reports first (get_project_context lists the recent ones, list_reports all of them) and pass the matching reportId to replace that report instead of creating a near-duplicate; a save whose title already exists in the project is refused. New reports are private; replacing a report preserves its sharing setting and updates what any existing public link shows. Uses no credits. Call set_report_sharing afterward only when the user explicitly requests public sharing, in their prompt or in instructions for the skill.",
    inputSchema: saveInputSchema,
    outputSchema: saveOutputSchema,
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      // A save with a reportId overwrites the stored document, with no undo.
      destructiveHint: true,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof saveInputSchema>>, context) => {
      // Resolved against the authorized project before the save: an id from
      // another project must not be stored, and a dangling one would render
      // as no template at all.
      if (args.templateId) {
        await ReportTemplateService.getReportTemplate(
          args.projectId,
          args.templateId,
        );
      }
      const saved = await ReportService.saveReport({
        projectId: args.projectId,
        organizationId: context.auth.organizationId,
        reportId: args.reportId,
        title: args.title,
        summary: args.summary,
        html: args.html,
        skill: args.skill,
        templateId: args.templateId,
        guidance:
          context.reportChoice && "guidance" in context.reportChoice
            ? context.reportChoice.guidance
            : undefined,
        // Never taken from the model: the label the transport derived from the
        // request.
        createdBy: context.auth.clientLabel ?? DEFAULT_CLIENT_LABEL,
        createdByUserId: context.auth.userId,
      });

      const path = reportPath(args.projectId, saved.reportId);
      const url = buildDashboardUrl(context.baseUrl, path);
      const { currentFormat, skillsOutdated } = saved;

      await runAfterResponse(
        captureServerEvent({
          distinctId: context.auth.userId,
          event: "report:saved",
          organizationId: context.auth.organizationId,
          properties: {
            project_id: args.projectId,
            skill: args.skill,
            used_template: Boolean(args.templateId),
            size_bytes: saved.htmlBytes,
            client: context.auth.clientLabel,
            is_update: !saved.created,
            current_format: currentFormat,
            source: "mcp",
          },
        }),
      );

      return mcpResponse({
        text: [
          ...(skillsOutdated ? [OUT_OF_DATE_SKILLS_NOTICE] : []),
          `${saved.created ? "Saved" : "Replaced"} report "${saved.title}" (${size(saved.htmlBytes)}). Open it at ${url}. Reply with ${skillsOutdated ? "that line, then " : ""}this link, a one-line verdict, and the single top action — do not paste the report into chat.`,
        ].join("\n"),
        meta: buildProjectMeta(context, args.projectId, path),
        structuredContent: {
          ...(skillsOutdated ? { notice: OUT_OF_DATE_SKILLS_NOTICE } : {}),
          reportId: saved.reportId,
          title: saved.title,
          created: saved.created,
          htmlBytes: saved.htmlBytes,
          url,
        },
      });
    },
  ),
};

// --------------------------------------------------------------- list_reports

const listInputSchema = {
  projectId: projectIdSchema,
  limit: z
    .number()
    .int()
    .min(1)
    .max(REPORT_MAX_LIST_LIMIT)
    .optional()
    .describe(
      `Reports per page, newest update first. Default ${REPORT_DEFAULT_LIST_LIMIT}, max ${REPORT_MAX_LIST_LIMIT}.`,
    ),
  offset: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Rows to skip. Omit for the first page."),
} as const;

const listOutputSchema = z.looseObject({
  reports: z.array(looseObjectOutputSchema),
  totalCount: z.number(),
  rowCount: z.number(),
  remaining: z.number(),
  ...optionalMetaOutputSchema,
});

export const listReportsTool = {
  name: "list_reports",
  config: {
    title: "List reports",
    description:
      "List a project's saved reports, newest update first: id, title, skill, who saved it, when, and a short summary preview. Call it before save_report and reuse the id of the report you are redoing, so the project collects one good report per job instead of near-duplicates. Uses no credits. For a report's full summary, use get_report; the HTML is only worth fetching to edit a specific passage.",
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
      const limit = args.limit ?? REPORT_DEFAULT_LIST_LIMIT;
      const offset = args.offset ?? 0;
      const { reports, totalCount, remaining } =
        await ReportService.listReports({
          projectId: args.projectId,
          limit,
          offset,
        });

      const rows = reports.map((report) => ({
        ...forAgent(report),
        summary: truncatePreview(report.summary),
      }));

      const blocks = rows.map((report) =>
        [
          `${report.id}  ${report.title}`,
          `  ${metaLine(report)}`,
          `  ${report.summary}`,
        ].join("\n"),
      );
      const shownEnd = offset + rows.length;
      const more =
        shownEnd < totalCount
          ? `${rows.length} shown, more available — pass offset ${shownEnd} for the next page.`
          : `${rows.length} shown.`;

      return mcpResponse({
        text: [
          rows.length > 0
            ? blocks.join("\n\n")
            : "No reports saved for this project yet.",
          "",
          `${formatCount(totalCount)} reports. ${more}`,
          REPORT_FORMAT_POINTER,
        ].join("\n"),
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/reports`,
        ),
        structuredContent: {
          reports: rows,
          totalCount,
          rowCount: rows.length,
          remaining,
          reportFormat: REPORT_FORMAT_POINTER,
        },
      });
    },
  ),
};

// ----------------------------------------------------------------- get_report

const getInputSchema = {
  projectId: projectIdSchema,
  reportId: z
    .string()
    .min(1)
    .describe("Report id from list_reports or save_report."),
  includeHtml: z
    .boolean()
    .optional()
    .describe(
      "Include the full HTML document. Leave it off unless you need to edit a specific passage: an 80 KB report is roughly 20,000 tokens, and a larger one is truncated by many clients. When you do fetch it, compare new TextEncoder().encode(html).length against the returned htmlBytes — if it is smaller your client truncated the read, so send the user to the app instead of saving the short version back over the good report.",
    ),
} as const;

const getOutputSchema = z.looseObject({
  // `html` is declared so clients see it in the tool's output schema; it is
  // present only when includeHtml was set.
  report: z.looseObject({
    shareUrl: z.string().nullable(),
    html: z.string().optional(),
  }),
  ...optionalMetaOutputSchema,
});

export const getReportTool = {
  name: "get_report",
  config: {
    title: "Get report",
    description:
      "Read one saved report: title, skill, attribution, size, the full summary, and shareUrl (null when the report is private or public sharing is unavailable on this deployment). It is the cheap way to see what a report already says before revising it; pass includeHtml only when you need the document itself. Reading never publishes a report. Uses no credits. To change sharing, use set_report_sharing, and only when the user explicitly requests it.",
    inputSchema: getInputSchema,
    outputSchema: getOutputSchema,
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof getInputSchema>>, context) => {
      // One read either way: includeHtml pulls the metadata and the document
      // together rather than selecting the same row twice.
      const { report, html } = args.includeHtml
        ? await ReportService.getReportWithHtml(args.projectId, args.reportId)
        : {
            report: await ReportService.getReport(
              args.projectId,
              args.reportId,
            ),
            html: null,
          };

      const path = reportPath(args.projectId, report.id);
      const url = buildDashboardUrl(context.baseUrl, path);
      const shareUrl = await reportShareUrl(report, context.baseUrl);

      return mcpResponse({
        // The document rides in both blocks because clients read one or the
        // other: Claude Code and other structuredContent-aware clients render
        // structuredContent and never see the text block, while text-only
        // clients see nothing else. Sending it once would silently drop the
        // report for half of them.
        text: [
          `${report.title} (${report.id})`,
          metaLine(report),
          url,
          shareUrl ? `Public link: ${shareUrl}` : "No public link available.",
          "",
          report.summary,
          ...(html
            ? [
                "",
                `HTML (${formatCount(report.sizeBytes)} bytes as stored — if what you received is shorter, your client truncated it and you must not save it back):`,
                html,
              ]
            : []),
        ].join("\n"),
        meta: buildProjectMeta(context, args.projectId, path),
        structuredContent: {
          report: {
            ...forAgent(report),
            htmlBytes: report.sizeBytes,
            url,
            shareUrl,
            ...(html ? { html } : {}),
          },
        },
      });
    },
  ),
};

const deleteInputSchema = {
  projectId: projectIdSchema,
  reportId: getInputSchema.reportId,
} as const;

export const deleteReportTool = {
  name: "delete_report",
  config: {
    title: "Delete report",
    description:
      "Permanently delete one saved report and make its shared link unavailable. Site audits, templates, and project context are kept. Uses no credits. Call list_reports to find the exact reportId.",
    inputSchema: deleteInputSchema,
    outputSchema: z.looseObject({
      reportId: z.string(),
      deleted: z.literal(true),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: true,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof deleteInputSchema>>, context) => {
      await ReportService.deleteReport(args.projectId, args.reportId);
      return mcpResponse({
        text: `Deleted report ${args.reportId}.`,
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/reports`,
        ),
        structuredContent: { reportId: args.reportId, deleted: true as const },
      });
    },
  ),
};
