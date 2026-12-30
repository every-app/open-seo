import { z } from "zod";

export const simpleAnalyticsCredentials = z.object({
  siteDomain: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.hostname("Enter the website domain, such as example.com.")),
  apiKey: z
    .string()
    .trim()
    .max(500)
    .regex(/^sa_api_key_[!-~]+$/, "Paste a Simple Analytics API key."),
});
