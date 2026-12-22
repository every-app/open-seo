import { and, eq, gt, like, lt } from "drizzle-orm";
import { db } from "@/db";
import { verification } from "@/db/schema";

/**
 * Single-use OAuth state. The state is a random nonce whose payload lives in
 * Better Auth's `verification` table and is deleted the moment a callback
 * presents it, so a captured consent URL cannot be replayed.
 */

const STATE_TTL_MS = 10 * 60 * 1_000;

export function bytesToBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export function newOAuthState() {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/** `flow` is part of the key, so one flow's state can't be spent in another. */
export async function saveOAuthState(input: {
  flow: string;
  key: string;
  value: string;
}) {
  const now = new Date();
  // Abandoned consents never come back to delete their row; sweep them here
  // so the table does not grow without bound.
  await db
    .delete(verification)
    .where(
      and(
        like(verification.identifier, `${input.flow}:%`),
        lt(verification.expiresAt, now),
      ),
    );
  await db.insert(verification).values({
    id: crypto.randomUUID(),
    identifier: `${input.flow}:${input.key}`,
    value: input.value,
    expiresAt: new Date(now.getTime() + STATE_TTL_MS),
  });
}

/**
 * Atomically delete and return the state's payload, or null when it is
 * unknown, already used, or expired. Two callbacks racing on one state can
 * only have one winner.
 */
export async function consumeOAuthState(input: {
  flow: string;
  key: string | null;
}) {
  if (!input.key) return null;
  const [row] = await db
    .delete(verification)
    .where(
      and(
        eq(verification.identifier, `${input.flow}:${input.key}`),
        gt(verification.expiresAt, new Date()),
      ),
    )
    .returning({ value: verification.value });
  return row?.value ?? null;
}
