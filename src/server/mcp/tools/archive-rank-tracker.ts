import { z } from "zod";
import { RankTrackingService } from "@/server/features/rank-tracking/services/RankTrackingService";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";

const inputSchema = {
  projectId: projectIdSchema,
  trackerId: z
    .string()
    .uuid()
    .describe("Rank tracker ID from get_rank_tracker."),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

export const archiveRankTrackerTool = {
  name: "archive_rank_tracker",
  config: {
    title: "Archive rank tracker",
    description:
      "Archive a rank tracker, as Archive does in the web app: its scheduled checks stop and it leaves get_rank_tracker's list and the project's tracker limit. Its keywords and position history are kept, not deleted. Calling create_rank_tracker again with the same domain, location, and language brings it back with that history and the new settings. Confirm with the user before archiving. Uses no credits.",
    inputSchema,
    outputSchema: z
      .object({
        trackerId: z.string(),
        archived: z.literal(true),
        ...optionalMetaOutputSchema,
      })
      .passthrough(),
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: true,
    },
  },
  handler: withMcpProjectAuth(async (args: Args, context) => {
    await RankTrackingService.updateConfig(args.trackerId, args.projectId, {
      isActive: false,
    });
    return mcpResponse({
      text: `Archived tracker ${args.trackerId}. Scheduled checks stopped; its keywords and position history were kept.`,
      meta: buildProjectMeta(
        context,
        args.projectId,
        `/p/${args.projectId}/rank-tracking`,
      ),
      structuredContent: { trackerId: args.trackerId, archived: true },
    });
  }),
};
