import { env } from "cloudflare:workers";

/**
 * Cloudflare Access mode: who opens every project and manages the team, from
 * ACCESS_OWNER_EMAILS. Null when it is unset, which makes everyone the Access
 * policy admits an owner.
 */
export function getAccessOwnerEmails() {
  const value = env.ACCESS_OWNER_EMAILS?.trim();
  if (!value) return null;
  return new Set(value.split(",").map((email) => email.trim().toLowerCase()));
}
