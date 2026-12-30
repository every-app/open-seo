import { z } from "zod";
import { AnalyticsMalformedResponseError } from "@/server/lib/analyticsApiErrors";
import { requestAnalyticsApi } from "@/server/lib/analyticsKeyRequest";
import { timeZoneSchema } from "@/types/schemas/schedule-time";

export const SIMPLE_ANALYTICS_HOST = "https://simpleanalytics.com";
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

export function createSimpleAnalyticsClient(
  site: string,
  apiKey: string,
  timeZone?: string,
) {
  type Range = { startDate: string; endDate: string };
  function read<F extends keyof typeof responses>(
    field: F,
    range: Range,
    referrer?: string,
  ): Promise<z.output<(typeof responses)[F]>>;
  async function read(
    field: keyof typeof responses,
    range: Range,
    referrer?: string,
  ) {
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
    if (referrer) params.set("referrer", referrer);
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
