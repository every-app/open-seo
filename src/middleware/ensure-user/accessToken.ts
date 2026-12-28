import { createRemoteJWKSet, jwtVerify } from "jose";
import { validateTeamDomain } from "@/shared/selfhost-checks";
import { AppError } from "@/server/lib/errors";

const jwksByTeamDomain = new Map<
  string,
  ReturnType<typeof createRemoteJWKSet>
>();

function getJwks(teamDomain: string) {
  const existing = jwksByTeamDomain.get(teamDomain);
  if (existing) return existing;

  const jwks = createRemoteJWKSet(
    new URL(`${teamDomain}/cdn-cgi/access/certs`),
  );
  jwksByTeamDomain.set(teamDomain, jwks);
  return jwks;
}

export function getValidatedTeamDomain(teamDomain: string) {
  const result = validateTeamDomain(teamDomain);
  if (!result.ok) throw new AppError("AUTH_CONFIG_MISSING", result.message);
  return result.origin;
}

/** The claims of a Cloudflare Access token made for this team and this
 *  Access application (its audience tag). Throws for any other token. */
export async function verifyAccessToken(
  token: string,
  expected: { teamDomain: string; audience: string },
) {
  const { payload } = await jwtVerify(token, getJwks(expected.teamDomain), {
    issuer: expected.teamDomain,
    audience: expected.audience,
  });
  return payload;
}
