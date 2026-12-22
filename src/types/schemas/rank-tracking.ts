import { MAX_ORGANIC_DEPTH } from "@/shared/rank-tracking";
import { z } from "zod";
import type { InferSelectModel } from "drizzle-orm";
import {
  RANK_DEVICES,
  RANK_DEVICE_OPTIONS,
  RANK_SCHEDULE_INTERVALS,
} from "@/shared/rank-tracking-options";
import type { rankTrackingConfigs } from "@/db/schema";
import {
  isSupportedLanguageCode,
  isSupportedLocationCode,
} from "@/shared/keyword-locations";
import {
  MAX_KEYWORDS_PER_CONFIG,
  MAX_TRACKED_KEYWORD_LENGTH,
} from "@/shared/rank-tracking";
import { comparePeriodSchema } from "@/types/schemas/rank-tracking-search";
import { domainField } from "@/types/schemas/domain";
import { scheduleTimeSchema } from "@/types/schemas/schedule-time";

// ---------------------------------------------------------------------------
// DB-derived types
// ---------------------------------------------------------------------------

export type RankTrackingConfig = InferSelectModel<typeof rankTrackingConfigs>;

/** Public tracker metadata needed by the report panels. */
export const RANK_REPORT_FIELDS = [
  "id",
  "domain",
  "devices",
  "locationCode",
  "locationName",
  "languageCode",
  "scheduleInterval",
  "serpDepth",
  "nextCheckAt",
] as const;
export type RankReportConfig = Pick<
  RankTrackingConfig,
  (typeof RANK_REPORT_FIELDS)[number]
>;

// ---------------------------------------------------------------------------
// API / UI types
// ---------------------------------------------------------------------------

export type RankCheckTriggerResult =
  | {
      ok: true;
      runId: string;
    }
  | {
      ok: false;
      reason: "already_running";
      blockingRunId: string | null;
    };

export interface RankTrackingDeviceResult {
  position: number | null;
  previousPosition: number | null;
  rankingUrl: string | null;
  serpFeatures: string[];
  /** When the shown position was checked; null before the first result. */
  checkedAt: string | null;
}

export interface RankTrackingRow {
  trackingKeywordId: string;
  keyword: string;
  matchCase: boolean;
  pinned: boolean;
  searchVolume: number | null;
  keywordDifficulty: number | null;
  cpc: number | null;
  desktop: RankTrackingDeviceResult;
  mobile: RankTrackingDeviceResult;
}

// ---------------------------------------------------------------------------
// Validation schemas
// ---------------------------------------------------------------------------

export type RankCheckScheduleTime = z.infer<typeof scheduleTimeSchema>;

const devicesEnum = z.enum(RANK_DEVICE_OPTIONS);
const scheduleEnum = z.enum(RANK_SCHEDULE_INTERVALS);
// Rank tracking runs against the SERP API, which serves any language in any
// country — but an unknown code is a *charged* DataForSEO failure, so reject
// it here at cost 0.
const languageCodeField = z
  .string()
  .max(10)
  .refine(isSupportedLanguageCode, "Unsupported language code");

export const getConfigsSchema = z.object({
  projectId: z.string().uuid(),
});

export const createConfigSchema = z.object({
  projectId: z.string().uuid(),
  domain: domainField,
  // A country code only: DataForSEO rejects every check for a code it doesn't
  // know. Cities go in locationName.
  locationCode: z
    .number()
    .int()
    .refine(isSupportedLocationCode, "Unsupported country")
    .optional(),
  languageCode: languageCodeField.optional(),
  locationName: z.string().min(1).max(200).optional(),
  devices: devicesEnum.optional(),
  serpDepth: z.number().int().min(10).max(MAX_ORGANIC_DEPTH).multipleOf(10),
  scheduleInterval: scheduleEnum.optional(),
  scheduleTime: scheduleTimeSchema.optional(),
  copyKeywordsFromConfigId: z.string().uuid().optional(),
});

export const updateConfigSchema = z.object({
  projectId: z.string().uuid(),
  configId: z.string().uuid(),
  domain: domainField.optional(),
  // Not limited to supported countries here: the edit form resends the saved
  // code, and older trackers hold a city's. The service rejects a changed one.
  locationCode: z.number().int().positive().optional(),
  languageCode: languageCodeField.optional(),
  locationName: z.string().min(1).max(200).nullable().optional(),
  devices: devicesEnum.optional(),
  serpDepth: z
    .number()
    .int()
    .min(10)
    .max(MAX_ORGANIC_DEPTH)
    .multipleOf(10)
    .optional(),
  scheduleInterval: scheduleEnum.optional(),
  scheduleTime: scheduleTimeSchema.optional(),
  isActive: z.boolean().optional(),
});

export const triggerCheckSchema = z.object({
  projectId: z.string().uuid(),
  configId: z.string().uuid(),
  maxCostCredits: z.number().int().positive().optional(),
  keywordIds: z
    .array(z.string().uuid())
    .max(MAX_KEYWORDS_PER_CONFIG)
    .optional(),
});

export const getLatestResultsSchema = z.object({
  projectId: z.string().uuid(),
  configId: z.string().uuid(),
  comparePeriod: comparePeriodSchema.optional(),
});

export const getLatestRunSchema = z.object({
  projectId: z.string().uuid(),
  configId: z.string().uuid(),
});

export const estimateCostSchema = z.object({
  projectId: z.string().uuid(),
  configId: z.string().uuid(),
});

export const previewRankCostSchema = updateConfigSchema
  .pick({
    projectId: true,
    configId: true,
    devices: true,
    locationCode: true,
    serpDepth: true,
  })
  .required()
  .partial({ configId: true });

export const addKeywordsSchema = z.object({
  projectId: z.string().uuid(),
  configId: z.string().uuid(),
  keywords: z
    .array(z.string().min(1).max(MAX_TRACKED_KEYWORD_LENGTH))
    .min(1)
    .max(MAX_KEYWORDS_PER_CONFIG),
  matchCase: z.boolean().optional(),
});

export const removeKeywordsSchema = z.object({
  projectId: z.string().uuid(),
  configId: z.string().uuid(),
  keywordIds: z.array(z.string().uuid()).min(1).max(MAX_KEYWORDS_PER_CONFIG),
});

export const setKeywordsPinnedSchema = z.object({
  projectId: z.string().uuid(),
  configId: z.string().uuid(),
  keywordIds: z.array(z.string().uuid()).min(1).max(MAX_KEYWORDS_PER_CONFIG),
  pinned: z.boolean(),
});

export const refreshMetricsSchema = z.object({
  projectId: z.string().uuid(),
  configId: z.string().uuid(),
});

const deviceEnum = z.enum(RANK_DEVICES);
const sinceDaysField = z.number().int().positive().max(730).default(365);

export const getKeywordHistorySchema = z.object({
  projectId: z.string().uuid(),
  configId: z.string().uuid(),
  trackingKeywordId: z.string().uuid(),
  sinceDays: sinceDaysField,
});

export const getConfigTrendSchema = z.object({
  projectId: z.string().uuid(),
  configId: z.string().uuid(),
  device: deviceEnum,
  sinceDays: sinceDaysField,
});

export const getPositionMatrixSchema = z.object({
  projectId: z.string().uuid(),
  configId: z.string().uuid(),
  device: deviceEnum,
  runLimit: z.number().int().positive().max(26).default(12),
});
