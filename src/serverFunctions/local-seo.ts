import { createServerFn } from "@tanstack/react-start";
import { LocalSeoService } from "@/server/features/local-seo/services/LocalSeoService";
import { FeatureFlag, isFeatureFlagOn } from "@/server/lib/featureFlags";
import {
  requireAuthenticatedRead,
  requireProjectContext,
  requireProjectRead,
} from "./middleware";
import {
  createLocalTrackerSchema,
  localLookupSchema,
  localProjectSchema,
  localScanIdSchema,
  localTrackerIdSchema,
  startLocalCheckSchema,
  updateLocalKeywordsSchema,
  updateLocalSettingsSchema,
} from "@/types/schemas/local-seo";

export const listLocalTrackers = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(localProjectSchema)
  .handler(({ context }) => LocalSeoService.listTrackers(context.projectId));
export const lookupLocalBusiness = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(localLookupSchema)
  .handler(({ data, context }) =>
    LocalSeoService.lookupBusiness(
      context.projectId,
      data.query,
      data.locationName,
      context.project.languageCode,
      context,
    ),
  );
export const createLocalTracker = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(createLocalTrackerSchema)
  .handler(({ data, context }) =>
    LocalSeoService.createTracker(
      { ...data, projectId: context.projectId },
      context.project.languageCode,
    ),
  );
export const getLocalTracker = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(localTrackerIdSchema)
  .handler(({ data, context }) =>
    LocalSeoService.getTracker(context.projectId, data.trackerId),
  );
export const updateLocalKeywords = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(updateLocalKeywordsSchema)
  .handler(({ data, context }) =>
    LocalSeoService.updateKeywords({ ...data, projectId: context.projectId }),
  );
export const updateLocalSettings = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(updateLocalSettingsSchema)
  .handler(({ data, context }) =>
    LocalSeoService.updateSettings({ ...data, projectId: context.projectId }),
  );
export const getScheduledLocalChecksPaused = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedRead)
  .handler(() => isFeatureFlagOn(FeatureFlag.PauseScheduledLocalChecks));
export const deleteLocalTracker = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(localTrackerIdSchema)
  .handler(async ({ data, context }) => ({
    deleted: await LocalSeoService.deleteTracker(
      context.projectId,
      data.trackerId,
    ),
  }));
export const startLocalCheck = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(startLocalCheckSchema)
  .handler(({ data, context }) =>
    LocalSeoService.startCheck(
      { ...data, projectId: context.projectId },
      { ...context, projectId: context.projectId },
    ),
  );
export const getLocalScan = createServerFn({ method: "POST" })
  .middleware(requireProjectRead)
  .validator(localScanIdSchema)
  .handler(({ data, context }) =>
    LocalSeoService.getScan(context.projectId, data.scanId),
  );
