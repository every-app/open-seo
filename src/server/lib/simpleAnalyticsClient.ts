import { z } from "zod";
import { AnalyticsMalformedResponseError } from "@/server/lib/analyticsApiErrors";
import { requestAnalyticsApi } from "@/server/lib/analyticsKeyRequest";
import { timeZoneSchema } from "@/types/schemas/schedule-time";

export const SIMPLE_ANALYTICS_HOST = "https://simpleanalytics.com";
export const SIMPLE_TOOLS_HOST = "https://dashboard.simpleanalytics.com";
export const TOOLS_LIMIT = 100;
export const FIELD_LIMIT = 1000;
const counts = z.object({
  visitors: z.int().nonnegative(),
  pageviews: z.int().nonnegative(),
});
const groups = z.array(counts.extend({ value: z.string() }));
const response = z.object({ ok: z.literal(true) });
const responses = {
  site: response.extend({ timezone: timeZoneSchema, pages: groups }),
  histogram: response.extend({
    histogram: z.array(counts.extend({ date: z.iso.date() })),
  }),
  pages: response.extend({ pages: groups }),
  referrers: response.extend({ referrers: groups }),
  utm_campaigns: response.extend({ utm_campaigns: groups }),
  events: response.extend({
    events: z.array(
      z.object({ name: z.string(), total: z.int().nonnegative() }),
    ),
  }),
};

const toolResult = z.object({
  hostname: z.string(),
  timezone: z.string(),
  histogram: z.unknown().optional(),
  lists: z
    .record(
      z.string(),
      z
        .array(counts.extend({ value: z.string().nullable() }))
        .transform((rows) => rows.filter((row) => row.value !== null)),
    )
    .optional(),
  events: z
    .array(z.object({ name: z.string().nullable(), count: z.number() }))
    .optional(),
});
export function createSimpleAnalyticsClient(
  site: string,
  apiKey: string,
  timeZone?: string,
  tools = false,
) {
  type Range = { startDate: string; endDate: string };
  function read<F extends keyof typeof responses>(
    field: F,
    range: Range,
    referrers?: string[],
  ): Promise<z.output<(typeof responses)[F]>>;
  async function read(
    field: keyof typeof responses,
    range: Range,
    referrers?: string[],
  ) {
    if (tools) {
      const tool =
        field === "events"
          ? "get_events"
          : field === "histogram"
            ? "get_histogram"
            : "get_stats";
      const body = await requestAnalyticsApi({
        providerName: "Simple Analytics",
        auth: { apiKey },
        cloud: true,
        url: SIMPLE_TOOLS_HOST + "/api/v1/tools/" + tool,
        method: "POST",
        body: {
          hostname: site,
          start: range.startDate,
          end: range.endDate,
          timezone: timeZone,
          ...(referrers
            ? {
                filters: {
                  rules: [
                    {
                      dimension: "referrer",
                      op: "eq",
                      values: referrers.map((engine) => engine + ":organic"),
                    },
                  ],
                },
              }
            : {}),
          ...(tool === "get_histogram"
            ? { interval: "day" }
            : { limit: field === "site" ? 1 : TOOLS_LIMIT }),
          ...(tool === "get_stats"
            ? { lists: [field === "site" ? "pages" : field] }
            : {}),
        },
      });
      const data = toolResult.safeParse(body);
      if (!data.success || data.data.hostname !== site)
        throw new AnalyticsMalformedResponseError("Simple Analytics");
      const { lists, timezone, histogram, events } = data.data;
      const parsed = responses[field].safeParse({
        ok: true,
        timezone,
        histogram,
        ...lists,
        events: events?.map((event) => ({
          name: event.name ?? "(unnamed)",
          total: event.count,
        })),
      });
      if (!parsed.success)
        throw new AnalyticsMalformedResponseError("Simple Analytics");
      return parsed.data;
    }
    const url = new URL(
      "/" + encodeURIComponent(site) + ".json",
      SIMPLE_ANALYTICS_HOST,
    );
    const params = url.searchParams;
    params.set("version", "6");
    params.set("info", "false");
    params.set("start", range.startDate);
    params.set("end", range.endDate);
    params.set("limit", field === "site" ? "1" : String(FIELD_LIMIT));
    if (timeZone) params.set("timezone", timeZone);
    if (referrers) params.set("referrer", referrers[0]);
    if (field === "histogram") params.set("interval", "day");
    if (field === "events") params.set("events", "*");
    params.set(
      "fields",
      field === "events" ? "visitors" : field === "site" ? "pages" : field,
    );
    const body = await requestAnalyticsApi({
      providerName: "Simple Analytics",
      auth: { apiKey, header: "Api-Key" },
      cloud: true,
      url: url.href,
    });
    const result = responses[field].safeParse(body);
    if (!result.success)
      throw new AnalyticsMalformedResponseError("Simple Analytics");
    return result.data;
  }
  return read;
}
