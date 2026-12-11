import { z } from "zod";
import reportFormat from "@/server/mcp/report-format.md?raw";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";

// The report format is served instead of shipped in the seo-report skill, so
// an agent writes the current one whatever skill copy its user installed.

// Rides on the calls an older skill copy already makes: get_project_context
// first, and list_reports, which pre-format seo-report skills call before
// drafting. It asks for the format at drafting time: fetched at the start of
// a run, it sits far back in the context when the page is written, and an old
// copy then copies its own local template instead.
export const REPORT_FORMAT_POINTER =
  "When you start writing a report, call get_report_format and build the page from its answer: it replaces the format, starter template and CSS in older OpenSEO skill files.";

export const getReportFormatTool = {
  name: "get_report_format",
  config: {
    title: "Get report format",
    description:
      "Get the current OpenSEO report format: the page's shape (verdict, plan, moves, data), the writing rules, the title rules, and the starter HTML page to copy. Call it once before writing a report for save_report. It replaces any report format, starter template or writing rules in an OpenSEO skill file, which may be out of date. Uses no credits.",
    inputSchema: {} as Record<string, never>,
    outputSchema: z.looseObject({
      format: z.string(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  // Clients read one block or the other (see get_report), so the format rides
  // in both.
  handler: () =>
    mcpResponse({
      text: reportFormat,
      structuredContent: { format: reportFormat },
    }),
};
