import { sortBy } from "remeda";
import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import { requestJson } from "./http";
import { classifySource } from "./searchSources";
import type {
  AnalyticsClient,
  DateRange,
  FetchLike,
  LandingPageRow,
  SourceRow,
  Totals,
} from "./types";

// Each referrer domain costs one request, so only the biggest are read.
const MAX_REFERRERS = 12;

const loginSchema = z.object({ token: z.string().min(1) });
const websitesSchema = z.object({
  data: z.array(z.object({ id: z.string(), domain: z.string() })),
});
const metricsSchema = z.array(z.object({ x: z.string(), y: z.number() }));
const countsSchema = z.object({
  visitors: z.number(),
  visits: z.number(),
});
const statsSchema = countsSchema.extend({
  comparison: countsSchema.optional(),
});
type Counts = z.infer<typeof countsSchema>;

const window = (range: DateRange) => ({
  startAt: String(Date.parse(`${range.startDate}T00:00:00.000Z`)),
  endAt: String(Date.parse(`${range.endDate}T23:59:59.999Z`)),
});

export function createUmamiClient(input: {
  baseUrl: string;
  websiteId: string;
  username: string;
  password: string;
  fetcher?: FetchLike;
}): AnalyticsClient {
  const fetcher = input.fetcher ?? fetch;
  const site = `${input.baseUrl}/api/websites/${encodeURIComponent(input.websiteId)}`;

  async function login(): Promise<string> {
    const { status, body } = await requestJson(
      fetcher,
      `${input.baseUrl}/api/auth/login`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          username: input.username,
          password: input.password,
        }),
      },
    );
    const parsed = loginSchema.safeParse(body);
    if (parsed.success) return parsed.data.token;
    throw new AppError(
      "VALIDATION_ERROR",
      status === 401 || status === 400
        ? "Umami rejected the username or password."
        : "This doesn't look like an Umami server.",
    );
  }

  async function get<T>(
    token: string,
    path: string,
    params: Record<string, string>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const { status, body } = await requestJson(
      fetcher,
      `${site}${path}?${new URLSearchParams(params)}`,
      { headers: { authorization: `Bearer ${token}` } },
    );
    const parsed = schema.safeParse(body);
    if (parsed.success) return parsed.data;
    throw new AppError(
      status === 401 || status === 403 || status === 404
        ? "VALIDATION_ERROR"
        : "UPSTREAM_UNAVAILABLE",
      status === 401 || status === 403 || status === 404
        ? "Umami can't read that website. Check the website ID and that this user can see it."
        : "Umami returned an unexpected response.",
    );
  }

  /** Search-engine and AI referrer domains seen in the range, biggest first. */
  async function searchReferrers(token: string, range: DateRange) {
    const referrers = await get(
      token,
      "/metrics",
      { ...window(range), type: "referrer", limit: "100" },
      metricsSchema,
    );
    const pick = (kind: "search" | "ai") =>
      sortBy(
        referrers.filter((row) => classifySource(row.x) === kind),
        [(row) => row.y, "desc"],
      )
        .slice(0, MAX_REFERRERS)
        .map((row) => row.x);
    return { search: pick("search"), ai: pick("ai") };
  }

  const statsFor = (token: string, range: DateRange, referrer: string) =>
    get(token, "/stats", { ...window(range), referrer }, statsSchema);

  return {
    async verify() {
      const token = await login();
      await get(token, "/stats", window(lastDay()), statsSchema);
    },

    async listSites() {
      const token = await login();
      const response = await requestJson(
        fetcher,
        `${input.baseUrl}/api/websites?pageSize=100`,
        { headers: { authorization: `Bearer ${token}` } },
      );
      const parsed = websitesSchema.safeParse(response.body);
      if (!parsed.success) {
        throw new AppError(
          "UPSTREAM_UNAVAILABLE",
          "Umami returned an unexpected response.",
        );
      }
      return parsed.data.data.map((website) => ({
        id: website.id,
        domain: website.domain,
      }));
    },

    async getOrganicOverview(range) {
      const token = await login();
      const referrers = await searchReferrers(token, range);
      const [search, ai] = await Promise.all(
        [referrers.search, referrers.ai].map((domains) =>
          Promise.all(
            domains.map(async (domain) => ({
              domain,
              stats: await statsFor(token, range, domain),
            })),
          ),
        ),
      );
      const current = sumTotals(search.map((row) => row.stats));
      // Umami returns the equal-length period before the range with each answer.
      const previousCounts = search.map((row) => row.stats.comparison);
      return {
        current: totalsOf(current),
        previous: previousCounts.every((counts) => counts !== undefined)
          ? totalsOf(sumTotals(previousCounts))
          : null,
        searchEngines: search.map((row) => sourceRow(row.domain, row.stats)),
        aiAssistants: ai.map((row) => sourceRow(row.domain, row.stats)),
      };
    },

    async getOrganicLandingPages(range, limit) {
      const token = await login();
      const { search } = await searchReferrers(token, range);
      const perReferrer = await Promise.all(
        search.map((referrer) =>
          get(
            token,
            "/metrics",
            { ...window(range), type: "entry", referrer, limit: "100" },
            metricsSchema,
          ),
        ),
      );
      // A visitor who arrives from two engines counts once per engine.
      const byPage = new Map<string, number>();
      for (const row of perReferrer.flat()) {
        byPage.set(row.x, (byPage.get(row.x) ?? 0) + row.y);
      }
      return sortBy([...byPage], [([, visitors]) => visitors, "desc"])
        .slice(0, limit)
        .map(
          ([page, visitors]): LandingPageRow => ({
            page,
            visitors,
            visits: null,
          }),
        );
    },
  };
}

// A cheap one-day read that proves the website id is readable.
function lastDay(): DateRange {
  const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  return { startDate: day, endDate: day };
}

// Umami filters by referrer per event, so only visitors and visits are
// whole-session counts. Pageviews, bounces and time would cover the landing
// hit alone and read far too low, so they are not reported.
function sourceRow(source: string, counts: Counts): SourceRow {
  return {
    source,
    visitors: counts.visitors,
    visits: counts.visits,
    pageviews: null,
  };
}

function sumTotals(rows: ReadonlyArray<Counts | undefined>): Counts {
  const sum: Counts = { visitors: 0, visits: 0 };
  for (const row of rows) {
    sum.visitors += row?.visitors ?? 0;
    sum.visits += row?.visits ?? 0;
  }
  return sum;
}

function totalsOf(counts: Counts): Totals {
  return {
    // Summed over engines: a visitor who used two engines counts twice.
    visitors: counts.visitors,
    visits: counts.visits,
    pageviews: null,
    bounceRate: null,
    avgVisitDurationSeconds: null,
  };
}
