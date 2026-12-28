import { env } from "cloudflare:workers";
import {
  getValidatedTeamDomain,
  verifyAccessToken,
} from "@/middleware/ensure-user/accessToken";

/**
 * The email of whoever Cloudflare Access let through, or null. Who gets in is
 * the Access policy's call alone. An AI client's request looks like its
 * owner's browser, so it can do what they can.
 */
export async function staffEmail(request: Request): Promise<string | null> {
  const audience = env.STAFF_ACCESS_AUD?.trim();
  const token = request.headers.get("cf-access-jwt-assertion");
  try {
    if (!env.TEAM_DOMAIN || !audience) {
      throw new Error("The staff site's Access settings are incomplete");
    }
    if (!token) throw new Error("No Access token on the request");
    const { email } = await verifyAccessToken(token, {
      teamDomain: getValidatedTeamDomain(env.TEAM_DOMAIN),
      audience,
    });
    // A service token has none: only people get in.
    return typeof email === "string" && email ? email : null;
  } catch (error) {
    // The message only: the error itself carries the person's claims.
    console.error(
      `[staff] refused a request: ${error instanceof Error ? error.message : "unknown"}`,
    );
    return null;
  }
}
