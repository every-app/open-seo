import { tool } from "ai";
import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import { GscService } from "@/server/features/gsc/services/GscService";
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
  canConnectWebsite,
}: {
  projectId: string;
  role: string;
  hasAnalytics: boolean;
  canConnectWebsite: boolean;
}) {
  const canManage = hasOrgPermission(role, { integration: ["manage"] });
  const missing: ProjectConnection[] = [];
  if (canManage && !(await GscService.getConnection(projectId)))
    missing.push(ProjectConnection.SearchConsole);
  if (canManage && !hasAnalytics) missing.push(ProjectConnection.Analytics);
  if (canConnectWebsite) missing.push(ProjectConnection.Website);
  if (!missing.length) return null;

  const inputSchema = z.object({ connection: z.enum(missing) });
  const action: AgentTool = {
    title: "Suggested a connection",
    async run(input, _context, item) {
      const { connection } = inputSchema.parse(input);
      item.suggestedConnection = connection;
      item.title = `Suggested connecting ${PROJECT_CONNECTION_NAMES[connection]}`;
      return {
        text: `Your reply now ends with a card to connect ${PROJECT_CONNECTION_NAMES[connection]}. Don't explain how to connect it. Answer with what you have.`,
        images: [],
      };
    },
  };
  return {
    action,
    definition: tool({
      description:
        "Show the user a card to connect a source this project is missing. search_console has their real Google clicks, impressions and positions. analytics has their traffic and conversions. website lets you read their pages, drafts and SEO settings and suggest edits. Use it when the request needs that source, or when it would make the answer clearly better. Otherwise don't. Never suggest one again that you suggested earlier in this chat, unless the user asks for something that can't be done without it.",
      inputSchema,
    }),
  };
}
