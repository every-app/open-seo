import { createServerFn } from "@tanstack/react-start";
import { WrappedRepository } from "@/server/features/wrapped/WrappedRepository";
import { WrappedService } from "@/server/features/wrapped/WrappedService";
import { AppError } from "@/server/lib/errors";
import { FeatureFlag, isFeatureFlagOn } from "@/server/lib/featureFlags";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { dashboardProjectInputSchema } from "@/types/schemas/dashboard";

// The project's SEO Wrapped deck, whatever its numbers. Opening it counts as
// seeing it, so the one-time popup never follows.
export const getSeoWrapped = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(dashboardProjectInputSchema)
  .handler(async ({ context }) => {
    if (!(await isFeatureFlagOn(FeatureFlag.SeoWrapped)))
      throw new AppError("NOT_FOUND");
    const [deck] = await Promise.all([
      WrappedService.getDeck(context.project),
      WrappedRepository.markSeen(context.userId, context.organizationId),
    ]);
    return deck;
  });

// The deck for the one-time popup: only for a user who has never opened
// SEO Wrapped, and only when the project grew. Null otherwise.
export const getSeoWrappedPopup = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(dashboardProjectInputSchema)
  .handler(async ({ context }) => {
    if (!(await isFeatureFlagOn(FeatureFlag.SeoWrapped))) return null;
    if (await WrappedRepository.hasSeen(context.userId)) return null;
    return WrappedService.getPositiveDeck(context.project);
  });

// The popup opened: it never shows again, on any project or device.
export const markSeoWrappedSeen = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(dashboardProjectInputSchema)
  .handler(async ({ context }) => {
    await WrappedRepository.markSeen(context.userId, context.organizationId);
    return { ok: true as const };
  });
