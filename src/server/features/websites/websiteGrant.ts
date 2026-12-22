import type {
  OAuthClientProvider,
  OAuthDiscoveryState,
  StoredOAuthClientInformation,
  StoredOAuthTokens,
} from "@modelcontextprotocol/client";
import { z } from "zod";
import { decryptSecret, encryptSecret } from "@/server/lib/apiKeyEncryption";

/**
 * What the MCP client library keeps for one sign-in: the OAuth client it
 * registered and the tokens, plus the PKCE verifier and discovered endpoints
 * while consent is open. It reads them back through an OAuthClientProvider.
 */
export type WebsiteGrant = {
  client?: StoredOAuthClientInformation;
  tokens?: StoredOAuthTokens;
  codeVerifier?: string;
  discovery?: OAuthDiscoveryState;
};

export const grantSchema = z.object({
  client: z.custom<StoredOAuthClientInformation>().optional(),
  tokens: z.custom<StoredOAuthTokens>().optional(),
  codeVerifier: z.string().optional(),
  discovery: z.custom<OAuthDiscoveryState>().optional(),
});

export const encryptGrant = (grant: WebsiteGrant) =>
  encryptSecret(JSON.stringify(grant));

export async function decryptGrant(encrypted: string): Promise<WebsiteGrant> {
  return grantSchema.parse(JSON.parse(await decryptSecret(encrypted)));
}

/** Reads and writes `grant` in place. Callers add what happens on a redirect. */
export function grantProvider(
  grant: WebsiteGrant,
  redirectUrl: string,
): Omit<OAuthClientProvider, "redirectToAuthorization"> {
  return {
    redirectUrl,
    // The providers' consent screens show this name.
    clientMetadata: {
      client_name: "OpenSEO",
      redirect_uris: [redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    clientInformation: () => grant.client,
    saveClientInformation: (client) => {
      grant.client = client;
    },
    tokens: () => grant.tokens,
    saveTokens: (tokens) => {
      grant.tokens = tokens;
    },
    codeVerifier: () => {
      if (!grant.codeVerifier) throw new Error("Missing PKCE verifier");
      return grant.codeVerifier;
    },
    saveCodeVerifier: (codeVerifier) => {
      grant.codeVerifier = codeVerifier;
    },
    discoveryState: () => grant.discovery,
    saveDiscoveryState: (discovery) => {
      grant.discovery = discovery;
    },
  };
}
