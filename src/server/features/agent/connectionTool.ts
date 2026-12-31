import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import { GscService } from "@/server/features/gsc/services/GscService";
import type { createWebsiteTools } from "@/server/features/websites/websiteTools";
import {
  PROJECT_CONNECTION_NAMES,
  ProjectConnection,
} from "@/types/schemas/agent";
import type { AgentTool } from "./tools";

/**
 * Shows the user a card to connect a missing source. It offers only what
 * isn't connected and this user may connect, so it is null when that's nothing.
 */
export async function createConnectionTool({
  projectId,
  role,
  hasAnalytics,
}: {
  projectId: string;
  role: string;
  hasAnalytics: boolean;
}) {
  const canManage = hasOrgPermission(role, { integration: ["manage"] });
  const missing: ProjectConnection[] = [];
  if (canManage && !(await GscService.getConnection(projectId)))
    missing.push(ProjectConnection.SearchConsole);
  if (canManage && !hasAnalytics) missing.push(ProjectConnection.Analytics);
  if (!missing.length) return null;

  const inputSchema = z.object({ connection: z.enum(missing) });
  const action: AgentTool = {
    title: "Suggested a connection",
    async run(input, _context, item) {
      const { connection } = inputSchema.parse(input);
      item.suggestedConnection = connection;
      item.title = `Suggested connecting ${PROJECT_CONNECTION_NAMES[connection]}`;
      return {
        text: `Your reply now ends with a card to connect ${PROJECT_CONNECTION_NAMES[connection]}. Answer with what you have.`,
        images: [],
      };
    },
  };
  return {
    action,
    definition: tool({
      description:
        "Show a missing connection card when needed. search_console has Google clicks, impressions and positions. analytics has traffic and conversions. Avoid repeating a suggestion.",
      inputSchema,
    }),
  };
}

// Keep CMS tools out of discovery until the user asks for a site change.
// The model identifies intent. Verify its supporting quote comes from this turn.
export function addWebsiteEditTool(
  question: string,
  websites: Awaited<ReturnType<typeof createWebsiteTools>>,
  tools: ToolSet,
  actions: Map<string, AgentTool>,
) {
  if (!websites.enabled) return;
  const inputSchema = z.object({
    editRequest: z
      .string()
      .trim()
      .min(1)
      .describe(
        "Quote the exact words in the current message asking OpenSEO to change the website.",
      ),
  });
  tools.prepare_website_edit = tool({
    description:
      "Start an explicitly requested edit to the user's site. For supported builders only. Never for reviews, public checks, reading drafts, writing copy in chat or instructions for someone else.",
    inputSchema,
  });
  actions.set("prepare_website_edit", {
    title: "Prepare a website edit",
    async run(input, _context, item) {
      const { editRequest } = inputSchema.parse(input);
      if (!question.includes(editRequest)) {
        item.failed = true;
        return {
          text: "No matching edit request. Continue without website access.",
          images: [],
        };
      }
      if (!websites.sites.length) {
        item.suggestedConnection = ProjectConnection.Website;
        item.title = `Suggested connecting ${PROJECT_CONNECTION_NAMES[ProjectConnection.Website]}`;
        return {
          text: "Your reply ends with a connection card for the requested edit. Explain the supported options in websiteBuilders. Nothing has changed yet.",
          images: [],
        };
      }
      Object.assign(tools, websites.tools);
      for (const [name, action] of websites.actions) actions.set(name, action);
      return {
        text: "Use search_tools to find the site's tools. Read the current values before suggesting the requested change for approval.",
        images: [],
      };
    },
  });
}
