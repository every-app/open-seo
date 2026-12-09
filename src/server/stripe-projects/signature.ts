import { constantTimeEqual } from "better-auth/crypto";
import { decodeProtectedHeader, importJWK, jwtVerify } from "jose";
import { z } from "zod";
import { getAuth } from "@/lib/auth";

// Stripe signs every Stripe Projects request twice while it moves providers
// from the shared-secret scheme to the public-key one:
//
// - `Stripe-Signature-V2`: a JWT signed with one of Stripe's Ed25519 keys and
//   bound to this request's method, URL and body. Checked whenever a Stripe
//   API key is configured to fetch the public keys with.
// - `Stripe-Signature: t=<unix seconds>,v1=<hex>`: HMAC-SHA256 of
//   "<t>.<raw body>" with the app's signing secret, the scheme Stripe uses for
//   webhooks. Checked when the JWT doesn't pass.
//
// Either one is enough while the signing secret is set, so the JWT adds
// nothing until that secret is removed; then it is the only way in.
export async function verifyStripeRequest(args: {
  request: Request;
  body: Uint8Array<ArrayBuffer>;
  signingSecret: string | undefined;
  apiKey: string | undefined;
  apiBaseUrl: string;
}) {
  const jwt = args.request.headers.get("stripe-signature-v2");
  if (
    jwt &&
    args.apiKey &&
    (await verifyJwtSignature({ ...args, jwt, apiKey: args.apiKey }))
  ) {
    return true;
  }
  if (!args.signingSecret) return false;
  return verifyHmacSignature({
    header: args.request.headers.get("stripe-signature"),
    body: args.body,
    secret: args.signingSecret,
  });
}

// --- Stripe-Signature-V2 ----------------------------------------------------

const MAX_SKEW_SECONDS = 60;
const MAX_LIFETIME_SECONDS = 5 * 60;
const KEYS_TTL_MS = 60 * 60 * 1000;
// Stripe is asked for its keys at most this often, so neither a stream of
// made-up tokens nor an outage on Stripe's side turns into a call per request.
const KEYS_FETCH_COOLDOWN_MS = 60 * 1000;
const KEYS_FETCH_TIMEOUT_MS = 5000;

const publicKeysSchema = z.object({
  public_keys: z.array(
    z.object({
      kid: z.string(),
      kty: z.string(),
      crv: z.string(),
      x: z.string(),
    }),
  ),
});
type PublicKey = z.infer<typeof publicKeysSchema>["public_keys"][number];

const claimsSchema = z.object({
  htu: z.string(),
  htm: z.string(),
  digest: z.string(),
  version: z.literal(1),
  iat: z.number(),
  exp: z.number(),
  jti: z.string().min(1),
});

// Per isolate. Stripe returns the current key and the previous ones that
// haven't expired. The fetch itself is what's cached, so requests arriving
// together share one call, and a failed call is not repeated until the
// cooldown has passed.
let fetchedKeys: { keys: Promise<PublicKey[]>; at: number } | null = null;

async function fetchPublicKeys(apiKey: string, apiBaseUrl: string) {
  const response = await fetch(`${apiBaseUrl}/v2/provisioning/public_keys`, {
    headers: {
      authorization: `Bearer ${apiKey}`,
      "stripe-version": "2026-05-27.dahlia",
    },
    signal: AbortSignal.timeout(KEYS_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Stripe public keys request failed: ${response.status}`);
  }
  return publicKeysSchema.parse(await response.json()).public_keys;
}

async function findPublicKey(kid: string, apiKey: string, apiBaseUrl: string) {
  const age = fetchedKeys ? Date.now() - fetchedKeys.at : Infinity;
  if (fetchedKeys && age < KEYS_TTL_MS) {
    const keys = await fetchedKeys.keys.catch(() => []);
    const key = keys.find((candidate) => candidate.kid === kid);
    // An unknown key id refetches, but not while the last fetch is fresh.
    if (key || age < KEYS_FETCH_COOLDOWN_MS) return key ?? null;
  }
  fetchedKeys = { keys: fetchPublicKeys(apiKey, apiBaseUrl), at: Date.now() };
  const keys = await fetchedKeys.keys;
  return keys.find((candidate) => candidate.kid === kid) ?? null;
}

async function verifyJwtSignature(args: {
  request: Request;
  body: Uint8Array<ArrayBuffer>;
  jwt: string;
  apiKey: string;
  apiBaseUrl: string;
}) {
  try {
    const { kid, alg } = decodeProtectedHeader(args.jwt);
    if (!kid || alg !== "EdDSA") throw new Error("unexpected JWT header");
    const jwk = await findPublicKey(kid, args.apiKey, args.apiBaseUrl);
    if (!jwk) throw new Error(`no Stripe public key with id ${kid}`);

    const { payload } = await jwtVerify(
      args.jwt,
      await importJWK({ kty: jwk.kty, crv: jwk.crv, x: jwk.x }, "EdDSA"),
      { algorithms: ["EdDSA"], typ: "JWT", clockTolerance: MAX_SKEW_SECONDS },
    );
    const claims = claimsSchema.parse(payload);
    const now = Date.now() / 1000;
    const digest = base64Url(await crypto.subtle.digest("SHA-256", args.body));
    const failed = [
      ["iat", claims.iat > now + MAX_SKEW_SECONDS],
      ["lifetime", claims.exp - claims.iat > MAX_LIFETIME_SECONDS],
      ["htm", claims.htm !== args.request.method.toUpperCase()],
      ["htu", normalizeUrl(claims.htu) !== normalizeUrl(args.request.url)],
      ["digest", claims.digest !== digest],
    ].find(([, bad]) => bad);
    if (failed) throw new Error(`${failed[0]} does not match the request`);
    if (!(await rememberTokenId(claims.jti, claims.exp))) {
      throw new Error("token was already used");
    }
    return true;
  } catch (error) {
    // A bad token, or Stripe's key endpoint failing. Every refusal is logged:
    // while the legacy signature still lets the request in, this is the only
    // sign that Stripe's JWTs aren't passing.
    console.warn("stripe-projects signature check failed", error);
    return false;
  }
}

// The URL without its fragment, as Stripe signs it.
function normalizeUrl(value: string) {
  const url = new URL(value);
  url.hash = "";
  return url.toString();
}

function base64Url(bytes: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

// A token is good for one request. Seen ids are kept in Better Auth's
// verification store until the token could no longer pass the expiry check.
async function rememberTokenId(jti: string, exp: number) {
  const { internalAdapter } = await getAuth().$context;
  const identifier = `stripe-projects-jti:${jti}`;
  if (await internalAdapter.findVerificationValue(identifier)) return false;
  await internalAdapter.createVerificationValue({
    identifier,
    value: "seen",
    expiresAt: new Date((exp + MAX_SKEW_SECONDS) * 1000),
  });
  return true;
}

// --- Stripe-Signature (HMAC) --------------------------------------------------

// While Stripe rotates the secret the header carries one v1 per secret, so any
// match is accepted. The five-minute window is Stripe's own replay tolerance.
const TOLERANCE_SECONDS = 5 * 60;

async function verifyHmacSignature(args: {
  header: string | null;
  body: Uint8Array<ArrayBuffer>;
  secret: string;
}) {
  const parts = (args.header ?? "").split(",").map((part) => part.split("="));
  const timestamp = parts.find(([key]) => key === "t")?.[1];
  if (!timestamp || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) {
    return false;
  }

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(args.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const prefix = encoder.encode(`${timestamp}.`);
  const signed = new Uint8Array(prefix.length + args.body.length);
  signed.set(prefix);
  signed.set(args.body, prefix.length);
  const expected = Array.from(
    new Uint8Array(await crypto.subtle.sign("HMAC", key, signed)),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");

  return parts.some(
    ([name, value]) =>
      name === "v1" && !!value && constantTimeEqual(expected, value),
  );
}
