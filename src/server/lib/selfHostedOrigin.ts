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
