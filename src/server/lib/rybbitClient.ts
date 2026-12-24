import { z } from "zod";
import { AnalyticsMalformedResponseError } from "@/server/lib/analyticsApiErrors";
import { requestAnalyticsApi } from "@/server/lib/analyticsKeyRequest";
import { screenSelfHostedOrigin } from "@/server/lib/selfHostedOrigin";
import { RYBBIT_CLOUD_HOST } from "@/shared/analytics";

const PROVIDER_NAME = "Rybbit";

// The most goals Rybbit returns per page, and the pages one report reads.
export const GOALS_PAGE_SIZE = 100;
const MAX_GOAL_PAGES = 10;

const organizationsSchema = z.array(
  z.object({
    sites: z.array(
      z.object({ id: z.string().min(1), name: z.string(), domain: z.string() }),
    ),
  }),
);
// Rybbit averages are null over a period with no sessions.
const overviewSchema = z.object({
  sessions: z.number(),
  users: z.number(),
  pageviews: z.number(),
  pages_per_session: z.number().nullable(),
  bounce_rate: z.number().nullable(),
  session_duration: z.number().nullable(),
});
const metricRowSchema = z.object({
  // Rybbit turns names that look like numbers, such as a campaign called
  // 2026, into JSON numbers.
  value: z.union([z.string(), z.number()]).transform(String),
  count: z.number(),
  pageviews: z.number().nullish(),
  bounce_rate: z.number().nullish(),
  time_on_page_seconds: z.number().nullish(),
});
const goalSchema = z.object({
  name: z.string().nullable(),
  goalType: z.string(),
  config: z.object({
    pathPattern: z.string().optional(),
    eventName: z.string().optional(),
  }),
  total_conversions: z.number(),
  total_sessions: z.number(),
});

export type RybbitSite = z.infer<
  typeof organizationsSchema
>[number]["sites"][number];
export type RybbitOverview = z.infer<typeof overviewSchema>;
export type RybbitMetricRow = z.infer<typeof metricRowSchema>;
export type RybbitGoal = z.infer<typeof goalSchema>;

/** Inclusive YYYY-MM-DD days, read in `timeZone`. */
export type RybbitRange = {
  startDate: string;
  endDate: string;
  timeZone: string;
};
/** Keeps the sessions whose `parameter` is exactly `value`. */
export type RybbitFilter = {
  parameter: "channel" | "hostname" | "entry_page";
  value: string;
};
type RybbitScope = { range: RybbitRange; filters?: readonly RybbitFilter[] };

/**
 * The origin requests go to: Rybbit Cloud as is, or a screened self-hosted
 * origin (see screenSelfHostedOrigin).
 */
export async function normalizeRybbitHost(input: string): Promise<string> {
  const trimmed = input.trim().replace(/\/+$/, "");
  if (trimmed === RYBBIT_CLOUD_HOST) return trimmed;
  return screenSelfHostedOrigin(trimmed, PROVIDER_NAME);
}

function scopeParams({ range, filters = [] }: RybbitScope) {
  return {
    start_date: range.startDate,
    end_date: range.endDate,
    time_zone: range.timeZone,
    ...(filters.length > 0
      ? {
          filters: JSON.stringify(
            filters.map(({ parameter, value }) => ({
              parameter,
              type: "equals",
              value: [value],
            })),
          ),
        }
      : {}),
  };
}

const sitePath = (siteId: string) => `/sites/${encodeURIComponent(siteId)}`;

export function createRybbitClient(input: { host: string; apiKey: string }) {
  async function get<T>(
    schema: z.ZodType<T>,
    path: string,
    params: Record<string, string> = {},
  ): Promise<T> {
    // A self-hosted host is re-screened on every call: its DNS can change
    // after the connection was saved.
    const origin = await normalizeRybbitHost(input.host);
    const query = new URLSearchParams(params).toString();
    const parsed = schema.safeParse(
      await requestAnalyticsApi({
        providerName: PROVIDER_NAME,
        auth: { apiKey: input.apiKey },
        cloud: origin === RYBBIT_CLOUD_HOST,
        url: `${origin}/api${path}${query ? `?${query}` : ""}`,
      }),
    );
    if (!parsed.success)
      throw new AnalyticsMalformedResponseError(PROVIDER_NAME);
    return parsed.data;
  }

  return {
    /** Sites the key can read, across every organization it belongs to. */
    async listSites(): Promise<RybbitSite[]> {
      const organizations = await get(organizationsSchema, "/organizations");
      return organizations.flatMap((organization) => organization.sites);
    },

    async overview(
      siteId: string,
      scope: RybbitScope,
    ): Promise<RybbitOverview> {
      const { data } = await get(
        z.object({ data: overviewSchema }),
        `${sitePath(siteId)}/overview`,
        scopeParams(scope),
      );
      return data;
    },

    /** The overview's metrics per day or week, empty periods included. */
    async timeSeries(
      siteId: string,
      scope: RybbitScope,
      bucket: "day" | "week",
    ) {
      const { data } = await get(
        z.object({
          data: z.array(overviewSchema.extend({ time: z.string() })),
        }),
        `${sitePath(siteId)}/overview/time-series`,
        { ...scopeParams(scope), bucket },
      );
      return data;
    },

    /**
     * The first `limit` values of `parameter`, most sessions first and then by
     * value, and how many values there are in all.
     */
    async metric(
      siteId: string,
      options: RybbitScope & {
        parameter:
          | "channel"
          | "referrer"
          | "utm_campaign"
          | "hostname"
          | "entry_page";
        limit: number;
      },
    ): Promise<{ rows: RybbitMetricRow[]; totalRows: number }> {
      const { data } = await get(
        z.object({
          data: z.object({
            data: z.array(metricRowSchema),
            totalCount: z.number(),
          }),
        }),
        `${sitePath(siteId)}/metric`,
        {
          ...scopeParams(options),
          parameter: options.parameter,
          limit: String(options.limit),
        },
      );
      return { rows: data.data, totalRows: data.totalCount };
    },

    /** The site's goals, with the sessions that completed each. */
    async goals(siteId: string, scope: RybbitScope): Promise<RybbitGoal[]> {
      const goals: RybbitGoal[] = [];
      for (let page = 1; page <= MAX_GOAL_PAGES; page++) {
        const body = await get(
          z.object({
            data: z.array(goalSchema),
            meta: z.object({ totalPages: z.number().int() }),
          }),
          `${sitePath(siteId)}/goals`,
          {
            ...scopeParams(scope),
            page: String(page),
            page_size: String(GOALS_PAGE_SIZE),
            // An order that new goals don't shift between pages.
            sort: "goalId",
            order: "asc",
          },
        );
        goals.push(...body.data);
        if (page >= body.meta.totalPages) break;
      }
      return goals;
    },
  };
}
