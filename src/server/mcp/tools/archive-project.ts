import { z } from "zod";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { ProjectService } from "@/server/features/projects/services/ProjectService";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import { buildDashboardUrl } from "@/server/mcp/urls";

const inputSchema = { projectId: projectIdSchema } as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

export const archiveProjectTool = {
  name: "archive_project",
  config: {
    title: "Archive project",
    description:
      "Archive a project the user no longer needs. It disappears from list_projects and its scheduled rank tracking and AI visibility checks stop; its data is kept. This can be undone: the user can restore it from the Archived section of the Projects page in the web app. The organization's only project can't be archived. Requires an owner or admin. Uses no credits.",
    inputSchema,
    outputSchema: z.looseObject({
      projectId: z.string(),
      archived: z.literal(true),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: true,
    },
  },
  handler: withMcpProjectAuth(async (args: Args, context) => {
    // Same gate as the archiveProject server function.
    requireOrgPermission(context.auth, { project: ["delete"] });
    await ProjectService.archiveProject(context.auth.organizationId, {
      projectId: args.projectId,
    });
    const { project } = context;
    const projectsUrl = buildDashboardUrl(context.baseUrl, "/projects");
    return mcpResponse({
      text: `Archived project ${project.name}${
        project.domain ? ` (${project.domain})` : ""
      }, id ${project.id}. The user can restore it from the Projects page: ${projectsUrl}`,
      meta: { url: projectsUrl },
      structuredContent: { projectId: project.id, archived: true as const },
    });
  }),
};
