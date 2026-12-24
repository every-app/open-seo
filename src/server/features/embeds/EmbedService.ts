import { hasOrgPermission } from "@/lib/org-permissions";
import { EmbedRepository } from "@/server/features/embeds/EmbedRepository";
import {
  SHARE_TOKEN_PATTERN,
  sharesEnabled,
} from "@/server/features/reports/shareAccess";
import { AppError } from "@/server/lib/errors";
import { EMBED_TOKEN_PREFIX } from "@/shared/embeds";
import { mintShareToken } from "@/shared/report-share";

// Embed links need what report share links need: accounts and a public origin.
// The same gate keeps the two from disagreeing about where a public link works.
async function requireEmbedsEnabled() {
  if (!(await sharesEnabled())) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Embed links are only available on hosted OpenSEO.",
    );
  }
}

async function getLink(projectId: string) {
  return { token: await EmbedRepository.getTokenForProject(projectId) };
}

async function enableLink(projectId: string, userId: string) {
  await requireEmbedsEnabled();
  await EmbedRepository.insertLink({
    projectId,
    token: EMBED_TOKEN_PREFIX + mintShareToken(),
    userId,
  });
  return getLink(projectId);
}

/** Deleting the row is the revocation; turning it back on mints a new token. */
async function disableLink(projectId: string) {
  await EmbedRepository.deleteLink(projectId);
  return getLink(projectId);
}

/**
 * Who a public request reads as: the member who made the link, in that link's
 * project. Null for every dead end (bad shape, unknown or revoked token,
 * archived project, creator gone from the organization or no longer allowed to
 * manage integrations, embeds off), so the routes answer them all the same way.
 */
async function resolveToken(token: string) {
  // Only strip the prefix for shape validation. The database must match the entire token.
  const secret = token.startsWith(EMBED_TOKEN_PREFIX)
    ? token.slice(EMBED_TOKEN_PREFIX.length)
    : token;
  if (!SHARE_TOKEN_PATTERN.test(secret) || !(await sharesEnabled()))
    return null;
  const link = await EmbedRepository.getLinkByToken(token);
  if (
    !link ||
    link.archivedAt !== null ||
    !link.role ||
    !hasOrgPermission(link.role, { integration: ["manage"] })
  )
    return null;
  return link;
}

export const EmbedService = {
  getLink,
  enableLink,
  disableLink,
  resolveToken,
};
