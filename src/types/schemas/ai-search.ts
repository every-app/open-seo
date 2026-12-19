import { z } from "zod";
import { WEB_SEARCH_COUNTRY_CODES } from "@/shared/prompt-search-countries";

export const PROMPT_EXPLORER_MAX_BRAND_LENGTH = 250;
export const PROMPT_EXPLORER_MAX_PROMPT_LENGTH = 500;

/** Stable identifiers for the four LLM models we expose. */
export const PROMPT_EXPLORER_MODELS = [
  "chat_gpt",
  "claude",
  "gemini",
  "perplexity",
] as const;

export const promptExplorerModelSchema = z.enum(PROMPT_EXPLORER_MODELS);
export type PromptExplorerModel = z.infer<typeof promptExplorerModelSchema>;

export const webSearchCountryCodeSchema = z.enum(WEB_SEARCH_COUNTRY_CODES);
export type WebSearchCountryCode = z.infer<typeof webSearchCountryCodeSchema>;

export const webSearchCountrySelectionSchema = z.union([
  webSearchCountryCodeSchema,
  z.literal("default"),
]);
export type WebSearchCountrySelection = z.infer<
  typeof webSearchCountrySelectionSchema
>;

export const promptExplorerInputSchema = z.object({
  projectId: z.string().min(1),
  prompt: z.string().trim().min(1).max(PROMPT_EXPLORER_MAX_PROMPT_LENGTH),
  models: z
    .array(promptExplorerModelSchema)
    .min(1)
    .max(4)
    .default(["chat_gpt"]),
  highlightBrand: z
    .string()
    .trim()
    .min(1)
    .max(PROMPT_EXPLORER_MAX_BRAND_LENGTH)
    .optional(),
  webSearch: z.boolean().default(true),
  webSearchCountryCode: webSearchCountryCodeSchema.optional(),
});

export type PromptExplorerInput = z.infer<typeof promptExplorerInputSchema>;

const promptExplorerCitationSchema = z.object({
  url: z.string(),
  domain: z.string().nullable(),
  title: z.string().nullable(),
  matchedBrand: z.boolean(),
});

export type PromptExplorerCitation = z.infer<
  typeof promptExplorerCitationSchema
>;

export const promptExplorerModelResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("success"),
    model: promptExplorerModelSchema,
    modelName: z.string().nullable(),
    text: z.string(),
    citations: z.array(promptExplorerCitationSchema),
    fanOutQueries: z.array(z.string()),
    brandMentioned: z.boolean().nullable(),
    outputTokens: z.number().int().nonnegative().nullable(),
    webSearch: z.boolean(),
    webSearchCountryCode: webSearchCountryCodeSchema.nullable(),
  }),
  z.object({
    status: z.literal("error"),
    model: promptExplorerModelSchema,
    errorCode: z.enum(["UPSTREAM_ERROR", "UNSUPPORTED_COUNTRY"]),
    message: z.string(),
  }),
]);

export type PromptExplorerModelResult = z.infer<
  typeof promptExplorerModelResultSchema
>;

export const promptExplorerResultSchema = z.object({
  prompt: z.string(),
  highlightBrand: z.string().nullable(),
  fetchedAt: z.string(),
  results: z.array(promptExplorerModelResultSchema),
});

export type PromptExplorerResult = z.infer<typeof promptExplorerResultSchema>;

/**
 * /p/$projectId/prompt-explorer query params. The full prompt config is
 * encoded in the URL so a search is shareable and cmd+click on a history
 * item opens the same answer in a new tab.
 */
export const promptExplorerSearchSchema = z.object({
  q: z.string().optional(),
  models: z
    .union([promptExplorerModelSchema, z.array(promptExplorerModelSchema)])
    .optional()
    .transform((value) =>
      value === undefined ? undefined : Array.isArray(value) ? value : [value],
    )
    .catch(undefined),
  web: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((value) =>
      value === undefined ? undefined : value === true || value === "true",
    )
    .catch(undefined),
  cc: webSearchCountrySelectionSchema.optional().catch("default"),
  hb: z.string().optional(),
});
