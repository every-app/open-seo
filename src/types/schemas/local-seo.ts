import { z } from "zod";
import { scheduleTimeSchema } from "./schedule-time";

const projectId = z.string().min(1);
export const localScheduleIntervalSchema = z.enum([
  "daily",
  "weekly",
  "monthly",
  "manual",
]);
export const localBusinessSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    cid: z.string().min(1).max(64).nullable(),
    placeId: z.string().min(1).max(256).nullable(),
    address: z.string().max(1000).nullable(),
    latitude: z.number().min(-85).max(85),
    longitude: z.number().min(-180).max(180),
  })
  .refine(
    (value) => value.cid != null || value.placeId != null,
    "Choose a Google Maps listing with a CID or place ID.",
  );

export const localProjectSchema = z.object({ projectId });
export const localTrackerIdSchema = localProjectSchema.extend({
  trackerId: z.uuid(),
});
export const localScanIdSchema = localProjectSchema.extend({
  scanId: z.uuid(),
});
export const localLookupSchema = localProjectSchema.extend({
  query: z.string().trim().min(2).max(200),
  /** A DataForSEO location name from the city search, e.g. "Pittsburgh,Pennsylvania,United States". */
  locationName: z.string().trim().min(1).max(200),
});
export const MAX_LOCAL_KEYWORDS = 20;
export const MAX_LOCAL_KEYWORD_LENGTH = 120;
const localKeywordsSchema = z
  .array(z.string().trim().min(1).max(MAX_LOCAL_KEYWORD_LENGTH))
  .max(MAX_LOCAL_KEYWORDS);
export const updateLocalKeywordsSchema = localTrackerIdSchema.extend({
  keywords: localKeywordsSchema,
});
export const localGridSizeSchema = z.union([z.literal(3), z.literal(5)]);
export const MAX_GRID_NAME_LENGTH = 60;
const gridNameSchema = z.string().trim().max(MAX_GRID_NAME_LENGTH).optional();
const localAreaShape = {
  gridSize: localGridSizeSchema,
  spacingKm: z.number().min(0.25).max(10),
};
export const createLocalTrackerSchema = localProjectSchema.extend({
  business: localBusinessSchema,
  gridName: gridNameSchema,
  keywords: localKeywordsSchema,
  ...localAreaShape,
  scheduleInterval: localScheduleIntervalSchema.optional(),
  scheduleTime: scheduleTimeSchema.optional(),
});
export const updateLocalSettingsSchema = localTrackerIdSchema
  .extend({
    gridName: gridNameSchema,
    area: z
      .object({
        ...localAreaShape,
        latitude: z.number().min(-85).max(85),
        longitude: z.number().min(-180).max(180),
      })
      .optional(),
    schedule: z
      .object({
        interval: localScheduleIntervalSchema,
        time: scheduleTimeSchema.optional(),
      })
      .optional(),
  })
  .refine(
    ({ area, schedule, gridName }) =>
      area || schedule || gridName !== undefined,
    "Choose a grid name, area or schedule to change.",
  );
export const startLocalCheckSchema = localTrackerIdSchema.extend({
  requestId: z.uuid(),
  maxCostCredits: z.number().int().nonnegative(),
});
