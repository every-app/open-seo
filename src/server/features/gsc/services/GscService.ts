import { and, eq } from "drizzle-orm";
import { chunk } from "remeda";
import { db } from "@/db";
import { account } from "@/db/schema";
import { GSC_OAUTH_PROVIDER_ID, GSC_WRITE_SCOPE } from "@/shared/gsc";
import { canMintGoogleAccessToken } from "@/server/features/google/googleOAuth";
import { AppError } from "@/server/lib/errors";
import { getGoogleAccessMode } from "@/server/features/google/googleAccess";
import {
  GATEWAY_GOOGLE_ACCOUNT_ID,
  getGatewayGoogleStatus,
} from "@/server/features/google/gatewayGoogle";
import {
  createGscClient,
  type GscSite,
  type GscSitemap,
  type UrlInspectionResult,
} from "@/server/lib/gscClient";
import {
  GscApiError,
  GscNotConnectedError,
  GscTokenError,
} from "@/server/lib/gscErrors";
export { GscNotConnectedError } from "@/server/lib/gscErrors";
import {
  buildSearchAnalyticsRequest,
  GSC_API_MAX_ROW_LIMIT,
  type GscPerformanceInput,
} from "@/server/features/gsc/searchAnalytics";
import {
  GscConnectionRepository,
  type GscConnection,
} from "@/server/features/gsc/repositories/GscConnectionRepository";
import { UrlInspectionService } from "@/server/features/gsc/services/UrlInspectionService";
import { DashboardCacheService } from "@/server/features/dashboard/services/DashboardCacheService";
import type {
  GscSearchAnalyticsRequest,
  GscSearchAnalyticsRow,
} from "@/server/lib/gscClient";

const SITE_UNVERIFIED_PERMISSION = "siteUnverifiedUser";

type GscPerformanceResult = {
  siteUrl: string;
  connectedBy: string | null;
  request: GscSearchAnalyticsRequest;
  rows: GscSearchAnalyticsRow[];
};

type GscSiteListResult = {
  accounts: Array<{
    accountId: string;
    email: string | null;
    requiresReconnect: boolean;
    propertiesUnavailable: boolean;
    apiDisabled: boolean;
    sites: GscSite[];
  }>;
};

/** Thrown when a project has no connected GSC property. */
async function getConnection(projectId: string): Promise<GscConnection | null> {
  return GscConnectionRepository.getByProjectId(projectId);
}

/** Whether this user has linked a google-search-console grant (regardless of
 *  whether they've picked a property yet). Drives the connect-vs-pick UI. */
async function userHasGrant(userId: string): Promise<boolean> {
  if ((await getGoogleAccessMode()) === "gateway") {
    return (await getGatewayGoogleStatus()).connected;
  }
  const rows = await db
    .select({ id: account.id })
    .from(account)
    .where(
      and(
        eq(account.userId, userId),
        eq(account.providerId, GSC_OAUTH_PROVIDER_ID),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/**
 * The Google accounts a member may pick a property from. Behind the gateway
 * there is one, their gateway connection (gatewayGoogle.ts), and only while
 * it is connected.
 */
async function listGrantsForUser(userId: string) {
  if ((await getGoogleAccessMode()) === "gateway") {
    return (await getGatewayGoogleStatus()).connected
      ? [
          {
            id: GATEWAY_GOOGLE_ACCOUNT_ID,
            accountId: GATEWAY_GOOGLE_ACCOUNT_ID,
          },
        ]
      : [];
  }
  return db
    .select({ id: account.id, accountId: account.accountId })
    .from(account)
    .where(
      and(
        eq(account.userId, userId),
        eq(account.providerId, GSC_OAUTH_PROVIDER_ID),
      ),
    );
}

/** Expected ways a stored grant fails to reach Search Console: no token could be
 *  minted (refresh token revoked or expired), or Google rejected the call
 *  (401/403). These surface a reconnect prompt without fault logging. */
export function isExpectedGrantFailure(error: unknown): boolean {
  if (error instanceof GscTokenError) return true;
  return (
    error instanceof GscApiError &&
    (error.status === 401 || error.status === 403)
  );
}

async function listSitesForUserWithGrantStatus(
  userId: string,
): Promise<GscSiteListResult> {
  const grants = await listGrantsForUser(userId);
  const accounts = await Promise.all(
    grants.map(async (grant) => {
      const client = createGscClient({
        userId,
        gscAccountId: grant.accountId,
      });

      try {
        const sites = await client.listSites();
        let email: string | null = null;
        try {
          email = await client.getUserInfoEmail();
        } catch {
          email = null;
        }
        return {
          accountId: grant.accountId,
          email,
          requiresReconnect: false,
          propertiesUnavailable: false,
          apiDisabled: false,
          sites,
        };
      } catch (error) {
        // A disabled API is a self-host setup fault, not a dead grant:
        // reconnecting can't fix it, so log it and show the setup message.
        const apiDisabled = error instanceof GscApiError && error.apiDisabled;
        const requiresReconnect = isExpectedGrantFailure(error) && !apiDisabled;
        if (!requiresReconnect) {
          console.error(
            "Failed to list Search Console sites for account",
            grant.accountId,
            error,
          );
        }
        return {
          accountId: grant.accountId,
          email: null,
          requiresReconnect,
          propertiesUnavailable: !requiresReconnect,
          apiDisabled,
          sites: [],
        };
      }
    }),
  );
  return { accounts };
}

/** Map a verified property to a project. Rejects unverified properties and
 *  properties not present on the connector's grant. */
async function setSite(input: {
  projectId: string;
  organizationId: string;
  siteUrl: string;
  accountId: string;
  userId: string;
}): Promise<GscConnection> {
  const grants = await listGrantsForUser(input.userId);
  if (!grants.some((grant) => grant.accountId === input.accountId)) {
    throw new AppError(
      "NOT_FOUND",
      "That Google account isn't connected to your OpenSEO account.",
    );
  }

  const client = createGscClient({
    userId: input.userId,
    gscAccountId: input.accountId,
  });
  const sites = await client.listSites();
  const match = sites.find((s) => s.siteUrl === input.siteUrl);
  if (!match) {
    throw new AppError(
      "NOT_FOUND",
      "That Search Console property isn't available on your connected Google account.",
    );
  }
  if (match.permissionLevel === SITE_UNVERIFIED_PERMISSION) {
    throw new AppError(
      "FORBIDDEN",
      "You don't have verified access to that Search Console property.",
    );
  }
  let connectedAccountEmail: string | null = null;
  try {
    connectedAccountEmail = await client.getUserInfoEmail();
  } catch {
    connectedAccountEmail = null;
  }
  return GscConnectionRepository.upsert({
    projectId: input.projectId,
    organizationId: input.organizationId,
    siteUrl: input.siteUrl,
    connectedByUserId: input.userId,
    gscAccountId: input.accountId,
    connectedAccountEmail,
  });
}

async function disconnect(input: { projectId: string }): Promise<void> {
  await GscConnectionRepository.deleteByProjectId(input.projectId);
  await DashboardCacheService.deleteGscCache(input.projectId);
}

/** Pass-through of GSC `searchAnalytics.query` for a project's connected property. */
async function getPerformance(
  input: GscPerformanceInput,
): Promise<GscPerformanceResult> {
  const connection = await GscConnectionRepository.getByProjectId(
    input.projectId,
  );
  if (!connection) {
    throw new GscNotConnectedError(input.projectId);
  }
  const request = buildSearchAnalyticsRequest(input);
  // The MCP input schema caps tool responses at 1,000; app consumers may
  // request Google's full page to compare low-click keywords accurately.
  if (input.rowLimit !== undefined)
    request.rowLimit = Math.max(
      1,
      Math.min(GSC_API_MAX_ROW_LIMIT, input.rowLimit),
    );

  const client = createGscClient({
    userId: connection.connectedByUserId,
    gscAccountId: connection.gscAccountId ?? undefined,
  });
  const rows = await client.querySearchAnalytics(connection.siteUrl, request);
  return {
    siteUrl: connection.siteUrl,
    connectedBy: connection.connectedAccountEmail,
    request,
    rows,
  };
}

type GscUrlInspection = {
  url: string;
  result: UrlInspectionResult | null;
  error?: string;
  /** HTTP status of a failed Search Console answer. */
  status?: number;
  /** Not sent because Search Console had started rate-limiting. */
  skipped?: boolean;
};

type GscInspectUrlsResult = {
  siteUrl: string;
  connectedBy: string | null;
  results: GscUrlInspection[];
};

/** A Worker opens at most 6 outbound connections at once and queues the
 *  rest, so a wider fan-out only makes the extra inspections wait. It is also
 *  well under Google's 600 inspections per minute per property. */
const INSPECT_CONCURRENCY = 5;

/** Inspect 1–N URLs against a project's connected property, a few at a
 *  time: Google answers each inspection in ~6 s, so a serial batch of ten
 *  held the request open for a minute. Per-URL failures are captured inline
 *  so one bad URL doesn't fail the batch; once Google rate-limits, the URLs
 *  not yet sent are skipped. Token/grant failures propagate so the caller can
 *  prompt a reconnect. Every answer is stored for the project's indexing
 *  monitor. */
async function inspectUrls(input: {
  projectId: string;
  urls: string[];
  languageCode?: string;
}): Promise<GscInspectUrlsResult> {
  const connection = await GscConnectionRepository.getByProjectId(
    input.projectId,
  );
  if (!connection) {
    throw new GscNotConnectedError(input.projectId);
  }
  const client = clientFor(connection);
  const results: GscUrlInspection[] = [];
  const inspectOne = async (url: string): Promise<GscUrlInspection> => {
    try {
      const result = await client.inspectUrl(
        connection.siteUrl,
        url,
        input.languageCode,
      );
      return { url, result };
    } catch (error) {
      if (error instanceof GscTokenError) throw error;
      return {
        url,
        result: null,
        error: error instanceof Error ? error.message : "Inspection failed",
        ...(error instanceof GscApiError ? { status: error.status } : {}),
      };
    }
  };
  for (const [index, wave] of chunk(
    input.urls,
    INSPECT_CONCURRENCY,
  ).entries()) {
    if (results.some((result) => result.status === 429)) {
      const skipped = input.urls.slice(index * INSPECT_CONCURRENCY);
      results.push(
        ...skipped.map((url) => ({
          url,
          result: null,
          error: "Skipped: Search Console rate limit reached. Retry later.",
          skipped: true,
        })),
      );
      break;
    }
    results.push(...(await Promise.all(wave.map(inspectOne))));
  }
  try {
    await UrlInspectionService.record(
      input.projectId,
      results.filter((result) => !result.skipped),
    );
  } catch (error) {
    console.error("Failed to store URL inspections", {
      projectId: input.projectId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  return {
    siteUrl: connection.siteUrl,
    connectedBy: connection.connectedAccountEmail,
    results,
  };
}

/**
 * Whether the grant behind a connection may submit sitemaps: it holds the
 * `webmasters` write scope. Grants made before OpenSEO asked for it hold only
 * `webmasters.readonly`; they keep reading, and need one reconnect to submit.
 * Scopes are stored comma-separated; older rows may use spaces.
 */
async function canSubmitSitemaps(connection: GscConnection): Promise<boolean> {
  const [grant] = await db
    .select({ scope: account.scope })
    .from(account)
    .where(
      and(
        eq(account.userId, connection.connectedByUserId),
        eq(account.providerId, GSC_OAUTH_PROVIDER_ID),
        connection.gscAccountId
          ? eq(account.accountId, connection.gscAccountId)
          : undefined,
      ),
    )
    .limit(1);
  return (grant?.scope ?? "").split(/[\s,]+/).includes(GSC_WRITE_SCOPE);
}

/** False once Google has revoked or expired the grant behind the connection. */
async function hasUsableGrant(connection: GscConnection): Promise<boolean> {
  return canMintGoogleAccessToken({
    providerId: GSC_OAUTH_PROVIDER_ID,
    userId: connection.connectedByUserId,
    accountId: connection.gscAccountId ?? undefined,
  });
}

function clientFor(connection: GscConnection) {
  return createGscClient({
    userId: connection.connectedByUserId,
    gscAccountId: connection.gscAccountId ?? undefined,
  });
}

/** The sitemaps Search Console lists for the connected property. */
async function listSitemaps(connection: GscConnection): Promise<GscSitemap[]> {
  return clientFor(connection).listSitemaps(connection.siteUrl);
}

/** Submit one sitemap to the connected property (needs the write scope). */
async function submitSitemap(
  connection: GscConnection,
  sitemapUrl: string,
): Promise<void> {
  await clientFor(connection).submitSitemap(connection.siteUrl, sitemapUrl);
}

export const GscService = {
  getConnection,
  userHasGrant,
  listSitesForUserWithGrantStatus,
  setSite,
  disconnect,
  getPerformance,
  inspectUrls,
  canSubmitSitemaps,
  hasUsableGrant,
  listSitemaps,
  submitSitemap,
};
