import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { shiftGa4Date } from "@/server/features/ga4/services/Ga4Dates";
import { PlausibleConnectionRepository } from "@/server/features/plausible/repositories/PlausibleConnectionRepository";
import { AppError } from "@/server/lib/errors";
import {
  canReachSelfHosted,
  listPlausibleSites,
  PlausibleApiError,
  queryPlausible,
  resolvePlausibleOrigin,
  type PlausibleFilter,
  type PlausibleQuery,
} from "@/server/lib/plausibleClient";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import type { PlausibleProblem } from "@/shared/plausible";
import { MIN_BETTER_AUTH_SECRET_LENGTH } from "@/shared/selfhost-checks";

const PERIOD_DAYS = 28;
const TOP_PAGES_LIMIT = 5;
const ORGANIC: PlausibleFilter = ["is", "visit:channel", ["Organic Search"]];
const TOTAL_METRICS = ["visitors", "visits", "pageviews", "bounce_rate"];

// Every App installs generate PLAUSIBLE_KEY_SECRET; elsewhere the Better Auth
// secret, like the Google tokens.
async function readEncryptionKey(): Promise<string | null> {
  const secret = (
    (await getOptionalEnvValue("PLAUSIBLE_KEY_SECRET")) ??
    (await getOptionalEnvValue("BETTER_AUTH_SECRET"))
  )?.trim();
  return secret && secret.length >= MIN_BETTER_AUTH_SECRET_LENGTH
    ? secret
    : null;
}

async function requireEncryptionKey(): Promise<string> {
  const key = await readEncryptionKey();
  if (!key) {
    throw new AppError(
      "AUTH_CONFIG_MISSING",
      `Set BETTER_AUTH_SECRET to at least ${MIN_BETTER_AUTH_SECRET_LENGTH} characters to store a Plausible API key. It encrypts the key.`,
    );
  }
  return key;
}

/** The last 28 complete UTC days, the 28 days before them, and each day. */
function periods(now = new Date()) {
  const end = shiftGa4Date(now.toISOString().slice(0, 10), -1);
  const start = shiftGa4Date(end, -(PERIOD_DAYS - 1));
  const previousEnd = shiftGa4Date(start, -1);
  const current: [string, string] = [start, end];
  const previous: [string, string] = [
    shiftGa4Date(previousEnd, -(PERIOD_DAYS - 1)),
    previousEnd,
  ];
  const days = Array.from({ length: PERIOD_DAYS }, (_, index) =>
    shiftGa4Date(start, index),
  );
  return { current, previous, days };
}

function totalsFrom(metrics: (number | null)[] | undefined) {
  return {
    visitors: metrics?.[0] ?? null,
    visits: metrics?.[1] ?? null,
    pageviews: metrics?.[2] ?? null,
    bounceRate: metrics?.[3] ?? null,
  };
}

const bareDomain = (domain: string) =>
  domain.toLowerCase().replace(/^www\./, "");

/** A key stored under a secret that has since changed can't be read back. */
async function decryptApiKey(encryptedApiKey: string): Promise<string> {
  const key = await readEncryptionKey();
  if (!key) throw new PlausibleApiError("stored_key_unreadable");
  try {
    return await symmetricDecrypt({ key, data: encryptedApiKey });
  } catch {
    throw new PlausibleApiError("stored_key_unreadable");
  }
}

async function getStatus(projectId: string) {
  const [connection, encryptionKey, canSelfHost] = await Promise.all([
    PlausibleConnectionRepository.getByProjectId(projectId),
    readEncryptionKey(),
    canReachSelfHosted(),
  ]);
  return {
    canStoreKey: encryptionKey !== null,
    canSelfHost,
    connection: connection
      ? { siteId: connection.siteId, baseUrl: connection.baseUrl }
      : null,
  };
}

/**
 * Saves the site only after the dashboard's own organic query succeeds, so
 * a wrong address, key, site or plan shows up next to the form instead of on
 * the dashboard.
 */
async function connect(input: {
  projectId: string;
  organizationId: string;
  userId: string;
  baseUrl?: string;
  siteId: string;
  apiKey: string;
}): Promise<{ connected: true } | { problem: PlausibleProblem }> {
  const encryptionKey = await requireEncryptionKey();
  let origin: string;
  try {
    origin = await resolvePlausibleOrigin(input.baseUrl);
    await queryPlausible(
      { origin, siteId: input.siteId, apiKey: input.apiKey },
      {
        metrics: ["visitors"],
        dateRange: periods().current,
        filters: [ORGANIC],
      },
    );
  } catch (error) {
    if (error instanceof PlausibleApiError) return { problem: error.problem };
    throw error;
  }
  await PlausibleConnectionRepository.upsert({
    projectId: input.projectId,
    organizationId: input.organizationId,
    baseUrl: origin,
    siteId: input.siteId,
    encryptedApiKey: await symmetricEncrypt({
      key: encryptionKey,
      data: input.apiKey,
    }),
    connectedByUserId: input.userId,
  });
  return { connected: true };
}

/**
 * The key's sites for the connect form, with the one matching the project's
 * website first picked, so most people never type the site.
 */
async function listSites(input: {
  apiKey: string;
  baseUrl?: string;
  projectDomain: string | null;
}): Promise<
  { sites: string[]; suggested: string | null } | { problem: PlausibleProblem }
> {
  try {
    const origin = await resolvePlausibleOrigin(input.baseUrl);
    const sites = await listPlausibleSites(origin, input.apiKey);
    const project = input.projectDomain
      ? bareDomain(input.projectDomain)
      : null;
    const suggested =
      sites.find((site) => bareDomain(site) === project) ??
      (sites.length === 1 ? sites[0] : null);
    return { sites, suggested: suggested ?? null };
  } catch (error) {
    if (error instanceof PlausibleApiError) return { problem: error.problem };
    throw error;
  }
}

async function disconnect(projectId: string): Promise<void> {
  await PlausibleConnectionRepository.deleteByProjectId(projectId);
}

/** Organic search visits from Plausible over the last 28 days. */
async function getDashboardReport(projectId: string) {
  const connection =
    await PlausibleConnectionRepository.getByProjectId(projectId);
  if (!connection) return { status: "not_connected" as const };

  const { current, previous, days } = periods();
  try {
    const site = {
      // Revalidated per report: a stored address can resolve differently later.
      origin: await resolvePlausibleOrigin(connection.baseUrl),
      siteId: connection.siteId,
      apiKey: await decryptApiKey(connection.encryptedApiKey),
    };
    const organic = (
      query: Omit<PlausibleQuery, "dateRange">,
      dateRange = current,
    ) => queryPlausible(site, { ...query, dateRange, filters: [ORGANIC] });

    const [currentRows, previousRows, trendRows, pageRows] = await Promise.all([
      organic({ metrics: TOTAL_METRICS }),
      organic({ metrics: TOTAL_METRICS }, previous),
      organic({ metrics: ["visits"], dimensions: ["time:day"] }),
      organic({
        metrics: ["visitors"],
        dimensions: ["visit:entry_page"],
        orderBy: [["visitors", "desc"]],
        limit: TOP_PAGES_LIMIT,
      }),
    ]);

    // Plausible leaves out days without visits; the chart needs every day.
    const visitsByDay = new Map(
      trendRows.map((row) => [row.dimensions[0], row.metrics[0] ?? 0]),
    );
    return {
      status: "ok" as const,
      siteId: connection.siteId,
      totals: totalsFrom(currentRows[0]?.metrics),
      prevTotals: totalsFrom(previousRows[0]?.metrics),
      trend: days.map((date) => ({
        date,
        visits: visitsByDay.get(date) ?? 0,
      })),
      topPages: pageRows.map((row) => ({
        page: row.dimensions[0] ?? "",
        visitors: row.metrics[0] ?? 0,
      })),
    };
  } catch (error) {
    if (error instanceof PlausibleApiError) {
      return { status: "problem" as const, problem: error.problem };
    }
    throw error;
  }
}

export const PlausibleService = {
  getStatus,
  connect,
  listSites,
  disconnect,
  getDashboardReport,
};
