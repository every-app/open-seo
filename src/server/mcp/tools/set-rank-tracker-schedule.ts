import { z } from "zod";
import {
  isScheduledRankTrackingInterval,
  scheduledChecksPerMonth,
} from "@/shared/rank-tracking";
import { RankTrackingRepository } from "@/server/features/rank-tracking/repositories/RankTrackingRepository";
import { RankTrackingService } from "@/server/features/rank-tracking/services/RankTrackingService";
import { getValidatedConfig } from "@/server/features/rank-tracking/services/RankTrackingKeywordService";
import { AppError } from "@/server/lib/errors";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import { scheduleTimeSchema } from "@/types/schemas/schedule-time";

const inputSchema = {
  projectId: projectIdSchema,
  trackerId: z
    .string()
    .uuid()
    .describe("Rank tracker ID from get_rank_tracker."),
  scheduleInterval: z
    .enum(["manual", "daily", "weekly", "monthly"])
    .describe(
      "New check schedule. Manual stops scheduled checks; daily, weekly, and monthly spend credits on every check.",
    ),
  scheduleTime: scheduleTimeSchema
    .optional()
    .describe(
      "When scheduled checks run. Pass the user's timeZone with it so their local time is converted for you; the schedule is then fixed in UTC and shifts an hour when their clocks change. Omit it unless the user asks for a specific time: the default spreads checks across quiet hours. Daily runs at this time every day, weekly on the given weekday, monthly at this time on the last day of the month. Checks start within about 15 minutes of the chosen time. Not valid with a manual schedule.",
    ),
  maxEstimatedScheduledCheckCredits: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      "Most credits per scheduled check, including retries, that the user approved. Required for daily, weekly, and monthly schedules once the tracker has keywords: call without it to get the per-check and monthly cost, show it to the user, then retry with the approved per-check figure.",
    ),
} as const;

type Args = z.infer<z.ZodObject<typeof inputSchema>>;

async function scheduledEstimateFor(
  args: Args,
  organizationId: string,
  scheduleInterval: "daily" | "weekly" | "monthly",
) {
  const { costUsd, costCredits, keywordCount } =
    await RankTrackingService.estimateCost(
      args.trackerId,
      args.projectId,
      organizationId,
    );
  const checksPerMonth = scheduledChecksPerMonth(scheduleInterval);
  const estimate = {
    scheduleInterval,
    keywordCount,
    costUsd,
    costCredits,
    checksPerMonth,
    monthlyCostUsd: costUsd * checksPerMonth,
    monthlyCostCredits: costCredits * checksPerMonth,
  };
  if (
    keywordCount > 0 &&
    (args.maxEstimatedScheduledCheckCredits == null ||
      costCredits > args.maxEstimatedScheduledCheckCredits)
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Each ${scheduleInterval} check of this tracker's ${keywordCount} keyword${keywordCount === 1 ? "" : "s"} costs up to ${costCredits} credits including retries (~$${costUsd.toFixed(4)} per check; up to ~${estimate.monthlyCostCredits} credits/month). The schedule was not changed. Show this recurring cost to the user, then retry with maxEstimatedScheduledCheckCredits set to the approved per-check estimate.`,
    );
  }
  return estimate;
}

export const setRankTrackerScheduleTool = {
  name: "set_rank_tracker_schedule",
  config: {
    title: "Set rank tracker schedule",
    description:
      "Change an existing rank tracker's check schedule to manual, daily, weekly, or monthly, and optionally when scheduled checks run. Scheduled checks spend credits on every check, and are skipped when credits run out. Moving to a scheduled interval needs the user's approval of the recurring cost: call without maxEstimatedScheduledCheckCredits to get the per-check and monthly cost without changing anything, show it to the user, then retry with the approved per-check estimate. Moving to manual stops future checks and needs no approval. Starts no check; to check positions now, use run_rank_tracker.",
    inputSchema,
    outputSchema: z
      .object({
        trackerId: z.string(),
        scheduleInterval: z.enum(["manual", "daily", "weekly", "monthly"]),
        nextCheckAt: z.string().nullable(),
        scheduledEstimate: z
          .looseObject({
            scheduleInterval: z.enum(["daily", "weekly", "monthly"]),
            keywordCount: z.number(),
            costUsd: z.number(),
            costCredits: z.number(),
            checksPerMonth: z.number(),
            monthlyCostUsd: z.number(),
            monthlyCostCredits: z.number(),
          })
          .optional(),
        ...optionalMetaOutputSchema,
      })
      .passthrough(),
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: Args, context) => {
    const scheduleInterval = isScheduledRankTrackingInterval(
      args.scheduleInterval,
    )
      ? args.scheduleInterval
      : null;
    const previous = await getValidatedConfig(args.trackerId, args.projectId);
    let scheduledEstimate = scheduleInterval
      ? await scheduledEstimateFor(
          args,
          context.billing.organizationId,
          scheduleInterval,
        )
      : undefined;

    await RankTrackingService.updateConfig(args.trackerId, args.projectId, {
      scheduleInterval: args.scheduleInterval,
      scheduleTime: args.scheduleTime,
    });
    // Keywords added to a manual tracker need no approval, so ones added
    // between the estimate and the update would join the schedule unpriced.
    // Re-price the saved tracker and restore the old schedule if it now costs
    // more than approved, as add_rank_tracking_keywords does.
    if (scheduleInterval) {
      try {
        scheduledEstimate = await scheduledEstimateFor(
          args,
          context.billing.organizationId,
          scheduleInterval,
        );
      } catch (error) {
        await RankTrackingRepository.updateConfig(
          args.trackerId,
          args.projectId,
          {
            scheduleInterval: previous.scheduleInterval,
            nextCheckAt: previous.nextCheckAt,
          },
        );
        throw error;
      }
    }
    const config = await getValidatedConfig(args.trackerId, args.projectId);

    const costText = !scheduledEstimate
      ? " No scheduled checks will run or spend credits; use run_rank_tracker to check positions."
      : scheduledEstimate.keywordCount === 0
        ? " It has no keywords yet, so checks spend nothing until keywords are added."
        : ` Each check costs at most ${scheduledEstimate.costCredits} credits including retries (up to ~${scheduledEstimate.monthlyCostCredits} credits/month).`;
    return mcpResponse({
      text: `Tracker ${args.trackerId} is now ${config.scheduleInterval}.${config.nextCheckAt ? ` Next scheduled check: ${config.nextCheckAt}.` : ""}${costText} No check was started.`,
      meta: buildProjectMeta(
        context,
        args.projectId,
        `/p/${args.projectId}/rank-tracking/${args.trackerId}`,
      ),
      structuredContent: {
        trackerId: args.trackerId,
        scheduleInterval: config.scheduleInterval,
        nextCheckAt: config.nextCheckAt,
        scheduledEstimate,
      },
    });
  }),
};
