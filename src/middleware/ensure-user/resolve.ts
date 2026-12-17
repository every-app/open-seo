import { env } from "cloudflare:workers";
import { getAuthMode, usesBetterAuth } from "@/lib/auth-mode";
import { resolveCloudflareAccessContext } from "./cloudflareAccess";
import { resolveLocalNoAuthContext } from "./delegated";
import { resolveEveryAppContext } from "./everyApp";
// oxlint-disable-next-line import/no-cycle -- existing cycle; untangle separately
import { resolveHostedContext } from "./hosted";
import type { EnsuredUserContext } from "./types";

// Resolves the authenticated user for a request's headers across every auth
// mode. Shared by ensureUserMiddleware (server functions) and raw API routes,
// which can't use function middleware.
export async function resolveUserContextFromHeaders(
  headers: Headers,
): Promise<EnsuredUserContext> {
  const authMode = getAuthMode(env.AUTH_MODE);
  if (authMode === "local_noauth") {
    return resolveLocalNoAuthContext();
  }
  if (usesBetterAuth(authMode)) {
    return resolveHostedContext(headers);
  }
  if (authMode === "everyapp") {
    return resolveEveryAppContext(headers);
  }
  return resolveCloudflareAccessContext(headers);
}
