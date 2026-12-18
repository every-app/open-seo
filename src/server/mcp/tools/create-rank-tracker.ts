import { MAX_ORGANIC_DEPTH } from "@/shared/rank-tracking";
import { waitUntil } from "cloudflare:workers";
import { z } from "zod";
import { RankTrackingService } from "@/server/features/rank-tracking/services/RankTrackingService";
import { AppError } from "@/server/lib/errors";
import { captureServerEvent } from "@/server/lib/posthog";
import { markOnboardingMilestone } from "@/server/email/onboarding-drip";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import {
  looseObjectOutputSchema,
  optionalMetaOutputSchema,
} from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import {
  languageCodeSchema,
  locationCodeSchema,
  projectIdSchema,
} from "@/server/mcp/schemas";
import { resolveMarket } from "@/shared/keyword-locations";
import { domainField } from "@/types/schemas/domain";
import { scheduleTimeSchema } from "@/types/schemas/schedule-time";

const inputSchema = {
  projectId: projectIdSchema,
  domain: domainField
    .optional()
    .describe(
      "Domain to track. Defaults to the project's domain. Accepts a hostname or URL and stores the normalized hostname.",
    ),
  locationCode: locationCodeSchema.optional(),
  languageCode: languageCodeSchema.optional(),
  locationName: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe(
      'Exact DataForSEO location name for local rank tracking, e.g. "Catonsville,Maryland,United States". Must come from search_serp_locations; free-form names like "Catonsville, MD" are rejected.',
    ),
  devices: z
    .enum(["desktop", "mobile", "both"])
    .optional()
    .describe("Devices to track. Defaults to mobile."),
  serpDepth: z
    .number()
    .int()
    .min(10)
    .max(MAX_ORGANIC_DEPTH)
    .multipleOf(10)
    .optional()
    .describe("Number of Google results to inspect. Defaults to 30."),
  scheduleInterval: z
    .enum(["manual", "daily", "weekly", "monthly"])
    .optional()
    .describe(
      "Check schedule. Defaults to manual so creating a tracker cannot cause future credit spend. Scheduled checks may use credits later.",
    ),
  scheduleTime: scheduleTimeSchema
    .optional()
    .describe(
      "When scheduled checks run. Pass the user's timeZone with it so their local time is converted for you; the schedule is then fixed in UTC and shifts an hour when their clocks change. Omit it unless the user asks for a specific time: the default spreads checks across quiet hours. Daily runs at this time every day, weekly on the given weekday, monthly at this time on the last day of the month. Checks start within about 15 minutes of the chosen time. Not valid with a manual schedule.",
    ),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

export function resolveRankTrackerInput(
  args: Args,
  project: {
    domain: string | null;
    locationCode: number;
    languageCode: string;
  },
) {
  const domain = args.domain ?? project.domain;
  if (!domain) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Provide a domain or set the project's domain first",
    );
  }
  return {
    projectId: args.projectId,
    domain,
    ...(args.locationName && { locationName: args.locationName }),
    ...resolveMarket(args, project),
    devices: args.devices ?? "mobile",
    serpDepth: args.serpDepth ?? MAX_ORGANIC_DEPTH,
    scheduleInterval: args.scheduleInterval ?? "manual",
    ...(args.scheduleTime && { scheduleTime: args.scheduleTime }),
  };
}

export const createRankTrackerTool = {
  name: "create_rank_tracker",
  config: {
    title: "Create rank tracker",
    description:
      "Create a rank tracker for a project. The domain and market default to the project's; devices default to mobile, search depth to 30, and schedule to manual. For local (city-level) tracking, call search_serp_locations first and pass its locationName verbatim. Creating an empty tracker uses no credits and starts no check, but scheduled checks spend credits whenever a tracker has keywords, including any kept when reactivating an archived tracker. Call get_rank_tracker first to avoid duplicates, and estimate_rank_tracker_cost before adding keywords to a scheduled tracker or starting a check.",
    inputSchema,
    outputSchema: z
      .object({
        trackerId: z.string(),
        config: looseObjectOutputSchema,
        ...optionalMetaOutputSchema,
      })
      .passthrough(),
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: Args, context) => {
    const config = await RankTrackingService.createConfig({
      ...resolveRankTrackerInput(args, context.project),
      projectMarket: context.project,
      reviewedTracker: context.auth.reviewed?.archivedTracker,
    });
    await markOnboardingMilestone(context.auth, "rankTrackingSetUp");
    waitUntil(
      captureServerEvent({
        distinctId: context.auth.userId,
        event: "rank_tracking:config_create",
        organizationId: context.auth.organizationId,
        properties: {
          project_id: args.projectId,
          devices: config.devices,
          schedule: config.scheduleInterval,
          source: "mcp",
        },
      }),
    );

    return mcpResponse({
      text: `Created rank tracker ${config.id} for ${config.domain} (${config.devices}, top ${config.serpDepth}, ${config.scheduleInterval}). No keywords were added, no check was started, and no credits were used.${config.locationName ? ` Local tracking for ${config.locationName}.` : ""}${config.nextCheckAt ? ` First scheduled check: ${config.nextCheckAt}.` : ""}${config.scheduleInterval === "manual" ? "" : " Scheduled checks use credits whenever the tracker has keywords, including any retained from an archived tracker. Get approval for the estimated cost before adding keywords."}`,
      meta: buildProjectMeta(
        context,
        args.projectId,
        `/p/${args.projectId}/rank-tracking/${config.id}`,
      ),
      structuredContent: {
        trackerId: config.id,
        config,
      },
    });
  }),
};
