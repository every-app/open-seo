import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { AppError } from "@/server/lib/errors";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { MIN_BETTER_AUTH_SECRET_LENGTH } from "@/shared/selfhost-checks";

// Analytics API keys and website sign-ins are encrypted with the same secret
// that encrypts stored Google OAuth tokens.
async function readEncryptionKey(): Promise<string | null> {
  const secret = (await getOptionalEnvValue("BETTER_AUTH_SECRET"))?.trim();
  return secret && secret.length >= MIN_BETTER_AUTH_SECRET_LENGTH
    ? secret
    : null;
}

async function getEncryptionKey(): Promise<string> {
  const key = await readEncryptionKey();
  if (!key) {
    throw new AppError(
      "AUTH_CONFIG_MISSING",
      `Set BETTER_AUTH_SECRET to at least ${MIN_BETTER_AUTH_SECRET_LENGTH} characters to save analytics API keys. It encrypts them.`,
    );
  }
  return key;
}

/** Whether this install can save an API key (BETTER_AUTH_SECRET is set). */
export async function canStoreApiKeys(): Promise<boolean> {
  return (await readEncryptionKey()) !== null;
}

export async function encryptSecret(data: string): Promise<string> {
  return symmetricEncrypt({ key: await getEncryptionKey(), data });
}

export async function decryptSecret(data: string): Promise<string> {
  return symmetricDecrypt({ key: await getEncryptionKey(), data });
}

/** The key encrypted for storage, and its last four characters for display. */
export async function encryptApiKey(apiKey: string) {
  return {
    encryptedApiKey: await encryptSecret(apiKey),
    apiKeyHint: apiKey.slice(-4),
  };
}
