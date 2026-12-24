import {
  SelfHostedAddressRejectedError,
  SelfHostedUnavailableError,
} from "@/server/lib/analyticsApiErrors";
import { normalizeAndValidateStartUrl } from "@/server/lib/audit/url-policy";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";

/**
 * The origin of a self-hosted analytics instance a person entered, after the
 * same SSRF screen as any user-supplied URL, and its DNS must answer with
 * public addresses only: a lookup that fails or finds nothing refuses it,
 * since the API key would go there. It must be https, because the key
 * travels as a header. Screen it again before every request, since its DNS
 * can change after the connection is saved, send with publicFetch, and never
 * follow redirects. Returns an origin with no trailing slash.
 */
export async function screenSelfHostedOrigin(
  input: string,
  providerName: string,
): Promise<string> {
  // An origin the operator listed in TRUSTED_ANALYTICS_ORIGINS is theirs by
  // configuration, not user input, so it skips the screen and the gateway.
  const trusted = await trustedOriginFor(input);
  if (trusted) return trusted;
  // The Docker edition reaches user-supplied addresses through a gateway that
  // carries crawler GETs only.
  if (await getOptionalEnvValue("CRAWL_GATEWAY_URL"))
    throw new SelfHostedUnavailableError(providerName);
  let validated: string;
  try {
    validated = await normalizeAndValidateStartUrl(input, {
      requirePublicDns: true,
    });
  } catch {
    throw new SelfHostedAddressRejectedError(providerName);
  }
  const url = new URL(validated);
  if (url.protocol !== "https:")
    throw new SelfHostedAddressRejectedError(providerName);
  return url.origin;
}

/**
 * The https origins the operator trusts for self-hosted analytics, from the
 * comma-separated TRUSTED_ANALYTICS_ORIGINS. Entries that are not a bare
 * https origin are ignored, so a typo can't widen what is trusted.
 */
export async function getTrustedAnalyticsOrigins(): Promise<Set<string>> {
  const raw = (await getOptionalEnvValue("TRUSTED_ANALYTICS_ORIGINS")) ?? "";
  const origins = new Set<string>();
  for (const part of raw.split(",")) {
    const value = part.trim().replace(/\/+$/, "");
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.protocol === "https:" && url.origin === value)
        origins.add(url.origin);
    } catch {
      // Not a URL: ignored.
    }
  }
  return origins;
}

/** Whether requests to this origin go out directly, like a cloud origin. */
export async function isTrustedAnalyticsOrigin(
  origin: string,
): Promise<boolean> {
  return (await getTrustedAnalyticsOrigins()).has(origin);
}

async function trustedOriginFor(input: string): Promise<string | null> {
  let origin: string;
  try {
    origin = new URL(input.trim()).origin;
  } catch {
    return null;
  }
  return (await isTrustedAnalyticsOrigin(origin)) ? origin : null;
}
