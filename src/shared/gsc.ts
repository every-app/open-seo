/** Better Auth providerId for the incremental Google Search Console connection.
 *  Kept in `shared` so both server (auth config, GSC client) and client (connect
 *  button) can reference it without importing the server-only auth config. */
export const GSC_OAUTH_PROVIDER_ID = "google-search-console";

export const GSC_DATA_SCOPE =
  "https://www.googleapis.com/auth/webmasters.readonly";

export const GSC_OAUTH_SCOPES = [
  "openid",
  "email",
  "profile",
  GSC_DATA_SCOPE,
] as const;

export const GSC_SELF_HOSTED_SETUP_DOCS_URL =
  "https://github.com/every-app/open-seo/blob/main/docs/SELF_HOSTING_GOOGLE_SEARCH_CONSOLE.md";

/** Values of the `brandedClassification` dimension, as Google returns them. */
export const GSC_BRANDED_CLASSIFICATIONS = ["BRANDED", "NON_BRANDED"] as const;
export type GscBrandedClassification =
  (typeof GSC_BRANDED_CLASSIFICATIONS)[number];

/** Values of the `scope` parameter on Search Console's `searchAnalytics.query`. */
export const GSC_SEARCH_SCOPES = ["overall", "generativeAi"] as const;
export type GscSearchScope = (typeof GSC_SEARCH_SCOPES)[number];

/** Prefix Google uses for verified social/video platform properties. */
export const GSC_PLATFORM_PREFIX = "sc-creator-profile:";

/** Platform metadata returned on `sites.list` / `sites.get` for platform properties. */
export type GscPlatformProperty = {
  platform: string;
  handle?: string;
};

const PLATFORM_LABELS: Record<string, string> = {
  youtube: "YouTube",
  instagram: "Instagram",
  tiktok: "TikTok",
  x: "X",
};

export function isGscPlatformProperty(siteUrl: string): boolean {
  return siteUrl.startsWith(GSC_PLATFORM_PREFIX);
}

/** Human-readable name for a platform property (e.g. "YouTube · @handle"). */
export function formatGscPlatformLabel(
  platformProperty?: {
    platform?: string | null;
    handle?: string | null;
  } | null,
): string | null {
  const rawPlatform = platformProperty?.platform?.trim();
  if (!rawPlatform) return null;
  const label =
    PLATFORM_LABELS[rawPlatform.toLowerCase()] ??
    rawPlatform.charAt(0).toUpperCase() + rawPlatform.slice(1);
  const handle = platformProperty?.handle?.trim();
  return handle ? `${label} · ${handle}` : label;
}
