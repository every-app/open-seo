import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import {
  AnalyticsConnectionRepository,
  type AnalyticsConnection,
} from "@/server/features/privacy-analytics/repositories/AnalyticsConnectionRepository";
import { shiftGa4Date } from "@/server/features/ga4/services/Ga4Dates";
import {
  comparisonValue,
  previousPeriod,
} from "@/server/features/ga4/services/Ga4ReportEnhancements";
import { normalizeAndValidateStartUrl } from "@/server/lib/audit/url-policy";
import { AppError } from "@/server/lib/errors";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { MIN_BETTER_AUTH_SECRET_LENGTH } from "@/shared/selfhost-checks";
import { createPlausibleClient } from "./plausibleClient";
import { createUmamiClient } from "./umamiClient";
import type { AnalyticsClient, DateRange, SiteRow, Totals } from "./types";

export type PrivacyAnalyticsProvider = AnalyticsConnection["provider"];

export type ConnectInput = {
  projectId: string;
  userId: string;
  provider: PrivacyAnalyticsProvider;
  baseUrl: string;
  siteId: string;
  username?: string;
  secret: string;
};

const DEFAULT_RANGE_DAYS = 28;
const TOTAL_KEYS = [
  "visitors",
  "visits",
  "pageviews",
  "bounceRate",
  "avgVisitDurationSeconds",
] as const satisfies ReadonlyArray<keyof Totals>;

async function encryptionKey(): Promise<string> {
  const secret = (await getOptionalEnvValue("BETTER_AUTH_SECRET"))?.trim();
  if (!secret || secret.length < MIN_BETTER_AUTH_SECRET_LENGTH) {
    throw new AppError(
      "AUTH_CONFIG_MISSING",
      `Set BETTER_AUTH_SECRET to at least ${MIN_BETTER_AUTH_SECRET_LENGTH} characters to store analytics credentials. It encrypts them.`,
    );
  }
  return secret;
}

/** The address a person pastes, reduced to the server's root: a copied API
 *  URL ("…/api/v2") or a trailing slash still works. The host must pass the
 *  same public-address check as an audit target. */
async function normalizeBaseUrl(input: string): Promise<string> {
  const url = new URL(await normalizeAndValidateStartUrl(input));
  const path = url.pathname.replace(/\/api(\/.*)?$/, "").replace(/\/+$/, "");
  return `${url.origin}${path}`;
}

function createClient(input: {
  provider: PrivacyAnalyticsProvider;
  baseUrl: string;
  siteId: string;
  username: string | null;
  secret: string;
}): AnalyticsClient {
  if (input.provider === "umami") {
    return createUmamiClient({
      baseUrl: input.baseUrl,
      websiteId: input.siteId,
      username: input.username ?? "",
      password: input.secret,
    });
  }
  return createPlausibleClient({
    baseUrl: input.baseUrl,
    siteId: input.siteId,
    apiKey: input.secret,
  });
}

/** A rejected address, login or site becomes a `problem` to show beside the
 *  form or return to an agent; the messages never contain the credentials. */
function toProblem(error: unknown): { problem: string } {
  if (error instanceof AppError && error.code === "CRAWL_TARGET_BLOCKED") {
    return { problem: "Use a public address for the analytics server." };
  }
  if (
    error instanceof AppError &&
    ["VALIDATION_ERROR", "UPSTREAM_UNAVAILABLE"].includes(error.code)
  ) {
    return {
      problem:
        error.message === error.code
          ? "Enter a valid address for the server."
          : error.message,
    };
  }
  throw error;
}

async function connect(
  input: ConnectInput,
): Promise<{ connected: true } | { problem: string }> {
  const key = await encryptionKey();
  try {
    if (input.provider === "umami" && !input.username) {
      return { problem: "Umami needs a username." };
    }
    const baseUrl = await normalizeBaseUrl(input.baseUrl);
    const username = input.provider === "umami" ? (input.username ?? "") : null;
    await createClient({ ...input, baseUrl, username }).verify();
    await AnalyticsConnectionRepository.upsert({
      projectId: input.projectId,
      provider: input.provider,
      baseUrl,
      siteId: input.siteId,
      username,
      secret: await symmetricEncrypt({ key, data: input.secret }),
      connectedByUserId: input.userId,
    });
    return { connected: true };
  } catch (error) {
    return toProblem(error);
  }
}

/** The sites these credentials can read, for picking a site id. `sites` is
 *  null when the server has no way to list them (an old or restricted Plausible). */
async function listSites(input: {
  provider: PrivacyAnalyticsProvider;
  baseUrl: string;
  username?: string;
  secret: string;
}): Promise<{ sites: SiteRow[] | null } | { problem: string }> {
  try {
    const baseUrl = await normalizeBaseUrl(input.baseUrl);
    if (input.provider === "umami" && !input.username) {
      return { problem: "Umami needs a username." };
    }
    const client = createClient({
      ...input,
      baseUrl,
      siteId: "",
      username: input.username ?? null,
    });
    return { sites: await client.listSites() };
  } catch (error) {
    return toProblem(error);
  }
}

/** What the client may see: never the secret. */
async function getConnectionSummary(projectId: string) {
  const connection =
    await AnalyticsConnectionRepository.getByProjectId(projectId);
  if (!connection) return null;
  return {
    provider: connection.provider,
    baseUrl: connection.baseUrl,
    siteId: connection.siteId,
    username: connection.username,
    connectedAt: connection.createdAt,
  };
}

async function disconnect(projectId: string): Promise<void> {
  await AnalyticsConnectionRepository.deleteByProjectId(projectId);
}

async function openClient(projectId: string) {
  const connection =
    await AnalyticsConnectionRepository.getByProjectId(projectId);
  if (!connection) {
    throw new AppError(
      "NOT_FOUND",
      "Umami or Plausible is not connected for this project.",
    );
  }
  let secret: string;
  try {
    secret = await symmetricDecrypt({
      key: await encryptionKey(),
      data: connection.secret,
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    // A rotated BETTER_AUTH_SECRET makes the stored secret unreadable.
    throw new AppError(
      "VALIDATION_ERROR",
      "The saved analytics credentials can't be read. Connect again.",
    );
  }
  return {
    connection,
    // Re-checked on every use: a hostname's address can change after it was saved.
    client: createClient({
      ...connection,
      baseUrl: await normalizeBaseUrl(connection.baseUrl),
      secret,
    }),
  };
}

function resolveRange(input: { startDate?: string; endDate?: string }) {
  if (Boolean(input.startDate) !== Boolean(input.endDate)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Provide both startDate and endDate, or neither.",
    );
  }
  if (input.startDate && input.endDate) {
    if (input.startDate > input.endDate) {
      throw new AppError("VALIDATION_ERROR", "startDate is after endDate.");
    }
    return { startDate: input.startDate, endDate: input.endDate };
  }
  // The last 28 complete UTC days.
  const endDate = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  return {
    startDate: shiftGa4Date(endDate, -(DEFAULT_RANGE_DAYS - 1)),
    endDate,
  };
}

function source(connection: AnalyticsConnection) {
  return { provider: connection.provider, siteId: connection.siteId };
}

async function getOrganicOverview(input: {
  projectId: string;
  startDate?: string;
  endDate?: string;
}) {
  const range: DateRange = resolveRange(input);
  const previousDateRange = previousPeriod(range);
  const { connection, client } = await openClient(input.projectId);
  const overview = await client.getOrganicOverview(range, previousDateRange);
  return {
    status: "ok" as const,
    source: source(connection),
    request: {
      resolvedDateRange: range,
      previousDateRange,
      channel: "organic_search" as const,
    },
    current: overview.current,
    previous: overview.previous,
    comparison: Object.fromEntries(
      TOTAL_KEYS.map((key) => [
        key,
        comparisonValue(
          overview.current[key],
          overview.previous?.[key] ?? null,
        ),
      ]),
    ),
    searchEngines: overview.searchEngines,
    aiAssistants: overview.aiAssistants,
    warnings: [
      ...(overview.previous === null ? ["previous_period_unavailable"] : []),
      ...(connection.provider === "umami"
        ? ["umami_reports_visitors_and_visits_only"]
        : []),
    ],
  };
}

async function getOrganicLandingPages(input: {
  projectId: string;
  startDate?: string;
  endDate?: string;
  limit: number;
}) {
  const range = resolveRange(input);
  const { connection, client } = await openClient(input.projectId);
  const rows = await client.getOrganicLandingPages(range, input.limit);
  return {
    status: "ok" as const,
    source: source(connection),
    request: { resolvedDateRange: range, channel: "organic_search" as const },
    rowCount: rows.length,
    rows,
    warnings: [],
  };
}

export const PrivacyAnalyticsService = {
  connect,
  listSites,
  getConnectionSummary,
  disconnect,
  getOrganicOverview,
  getOrganicLandingPages,
};
