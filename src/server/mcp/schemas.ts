import { z } from "zod";
import {
  isSupportedLanguageCode,
  isSupportedLocationCode,
} from "@/shared/keyword-locations";
import { ENGINES } from "@/shared/guidelines/engines";

export const DEFAULT_LOCATION_CODE = 2840;

export const projectIdSchema = z
  .string()
  .min(1)
  .describe(
    "Required. The OpenSEO project ID to scope this call to. Get one from list_projects.",
  );

// Country codes only. DataForSEO rejects an unknown location_code with a 40501
// "Invalid Field" on every task it was sent with, and agents guess codes.
// Cities and regions go through locationName, which the tools that take it
// validate separately.
export const locationCodeSchema = z
  .number()
  .int()
  .refine(isSupportedLocationCode, {
    message:
      "Unsupported location code. Use a country code such as 2840 (United States) or 2826 (United Kingdom); for a city or region, pass locationName from search_serp_locations where the tool accepts it.",
  })
  .describe(
    "DataForSEO country location code (e.g. 2840 United States, 2826 United Kingdom). Defaults to the project's default market (see list_projects; editable in project settings). See dataforseo.com/help-center/locations. Some countries (e.g. Iceland, 2352) are served from Google Ads data: keyword volume/CPC/trends work, but keyword difficulty, search intent, and domain analytics are unavailable.",
  );

export const languageCodeSchema = z
  .string()
  .refine(isSupportedLanguageCode, {
    message:
      "Unsupported language code. Use a supported code such as 'en', 'es', 'de', or 'fr'.",
  })
  .describe(
    "Language code (e.g. 'en', 'es', 'vi'). Defaults to the project's default market language (see list_projects).",
  );

export const guidelineEnginesSchema = z
  .array(z.enum(ENGINES))
  .min(1)
  .max(2)
  .optional()
  .describe(
    'Whose content guidelines to judge against: ["google"] (default), ["google","bing"], or ["bing"]. Bing adds its Webmaster Guidelines: robots.txt as Bingbot reads it, noarchive/nocache/nosnippet for Copilot citations, sitemap and redirect hygiene, grounding (content that stands on its own, one main topic, key facts first) and prompt injection. A rule both engines state is judged once for both; verdicts are reported per engine.',
  );
