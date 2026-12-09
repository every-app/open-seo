import { ProjectService } from "@/server/features/projects/services/ProjectService";
import { mcpResponse } from "@/server/mcp/formatters";
import { type ToolContext } from "@/server/mcp/context";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { buildDashboardUrl } from "@/server/mcp/urls";
import { AppError } from "@/server/lib/errors";
import { parseResearchTarget } from "@/shared/researchScope";
import { z } from "zod";

const inputSchema = {
  domain: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Only list projects for this website, e.g. acme.com. A URL or a www. address works too. Omit to list every project.",
    ),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

// Project domains are stored as bare lowercase hosts (projects.ts), which is
// what parseResearchTarget reduces a URL or www. address to.
function hostnameFilter(domain: string) {
  const parsed = parseResearchTarget(domain);
  if (!parsed.ok) {
    throw new AppError(
      "VALIDATION_ERROR",
      `domain: ${parsed.message}. Pass a website such as acme.com, or omit domain to list every project.`,
    );
  }
  return parsed.target.hostname;
}

export const listProjectsTool = {
  name: "list_projects",
  config: {
    title: "List projects",
    description:
      "List the user's projects with their id, name, domain, and default market. Use it whenever another OpenSEO tool needs a projectId: pass the project's id. When you know the website, pass domain: a workspace can hold hundreds of projects. Tools fall back to the project's default market when a call omits location or language. Uses no credits. When there is no project yet, use create_project.",
    inputSchema,
    outputSchema: z.looseObject({
      projects: z.array(
        z
          .object({
            id: z.string(),
            name: z.string(),
            domain: z.string().nullable().optional(),
            locationCode: z.number(),
            languageCode: z.string(),
            url: z.string(),
          })
          .passthrough(),
      ),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: async (args: Args, context: ToolContext) => {
    const { baseUrl } = context.auth;
    const hostname = args.domain ? hostnameFilter(args.domain) : null;
    const allProjects = await ProjectService.listProjects(context.auth);
    const projects = hostname
      ? allProjects.filter((p) => p.domain === hostname)
      : allProjects;
    const lines =
      projects.length === 0
        ? [
            hostname
              ? `No project for ${hostname} among ${allProjects.length}. If it is new, ask the user to confirm, then call create_project with domain ${hostname}; omit domain here to list every project.`
              : "No projects yet. Ask the user for their website, then call create_project with its domain. Creating a project uses no credits.",
          ]
        : projects.map(
            (p) =>
              `- ${p.id}  ${p.name}${p.domain ? ` (${p.domain})` : ""}  market:${p.locationCode}/${p.languageCode}`,
          );
    return mcpResponse({
      text: `Projects${hostname ? ` for ${hostname}` : ""} (${projects.length}):\n${lines.join("\n")}`,
      meta: {
        url: buildDashboardUrl(baseUrl, "/"),
      },
      structuredContent: {
        projects: projects.map((p) => ({
          id: p.id,
          name: p.name,
          domain: p.domain,
          locationCode: p.locationCode,
          languageCode: p.languageCode,
          url: buildDashboardUrl(baseUrl, `/p/${p.id}`),
        })),
      },
    });
  },
};
