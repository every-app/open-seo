import { z } from "zod";

// Only public page paths, never query strings, free-tool inputs or report tokens.
const page = z
  .string()
  .max(200)
  .regex(/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/)
  .refine((path) => !/^\/(api|r|seo-report\/r)\//.test(path));
const tag = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).replaceAll("\0", "").slice(0, 200))
  .optional()
  .catch(undefined);

export const campaignSchema = z.object({
  utm_source: tag,
  utm_medium: tag,
  utm_campaign: tag,
  utm_content: tag,
});

export const signupSourceSchema = campaignSchema.extend({
  landing_page: page.optional().catch(undefined),
  last_page: page.optional().catch(undefined),
  referrer_domain: z.hostname().max(253).optional().catch(undefined),
});

export type SignupSource = z.infer<typeof signupSourceSchema>;
