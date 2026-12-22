import { z } from "zod";
import {
  bytesToBase64Url,
  consumeOAuthState,
  newOAuthState,
  saveOAuthState,
} from "@/server/lib/oauthState";
import type { GoogleLinkProvider } from "@/shared/google-link";

/**
 * Single-use OAuth state and PKCE for the Google data-grant flow
 * (googleOAuth.ts). The PKCE verifier is an HMAC of the state.
 */

const oauthStateSchema = z.object({
  userId: z.string().min(1),
  callbackPath: z.string().min(1),
});

const FLOW = "google-link";

export async function getCodeVerifier(input: {
  state: string;
  clientSecret: string;
  provider: GoogleLinkProvider;
}) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(
      `openseo:${input.provider}:pkce:${input.clientSecret}`,
    ),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(input.state),
  );
  return bytesToBase64Url(new Uint8Array(signature));
}

export async function getCodeChallenge(verifier: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  return bytesToBase64Url(new Uint8Array(digest));
}

/** Persist a fresh state and return the nonce to send to Google. */
export async function createState(input: {
  provider: GoogleLinkProvider;
  userId: string;
  callbackPath: string;
}) {
  const state = newOAuthState();
  await saveOAuthState({
    flow: FLOW,
    key: `${input.provider}:${state}`,
    value: JSON.stringify({
      userId: input.userId,
      callbackPath: input.callbackPath,
    }),
  });
  return state;
}

export async function consumeState(input: {
  state: string | null;
  provider: GoogleLinkProvider;
}) {
  const value = await consumeOAuthState({
    flow: FLOW,
    key: input.state && `${input.provider}:${input.state}`,
  });
  if (!value) return null;
  try {
    return oauthStateSchema.parse(JSON.parse(value));
  } catch {
    return null;
  }
}
