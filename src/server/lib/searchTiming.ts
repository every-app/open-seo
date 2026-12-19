import { AsyncLocalStorage } from "node:async_hooks";

const keywordTimings = new AsyncLocalStorage<{
  start: number;
  fields: Record<string, number>;
}>();
const providerFields = new Map([
  ["/v3/dataforseo_labs/google/keyword_suggestions/live", "suggestions"],
  ["/v3/dataforseo_labs/google/keyword_ideas/live", "ideas"],
  ["/v3/dataforseo_labs/google/related_keywords/live", "related"],
  ["/v3/keywords_data/google_ads/search_volume/live", "local_volume"],
  ["/v3/keywords_data/google_ads/keywords_for_keywords/live", "ads_ideas"],
  ["/v3/serp/google/organic/live/advanced", "rankings_live"],
  ["/v1/monitor/google", "rankings_live"],
  ["/v3/serp/google/organic/task_post", "rankings_submit"],
  ["/v3/serp/google/organic/task_get", "rankings_poll"],
]);

/** One set of timings per search, even when several users share a Worker.
 * Send only these numeric fields with the result, never a task id or URL. */
export async function withKeywordTimings<T>(run: () => Promise<T>) {
  const timings: Record<string, number> = {};
  const start = performance.now();
  const result = await keywordTimings.run({ start, fields: timings }, run);
  return {
    ...result,
    timings: { ...timings, server_ms: Math.round(performance.now() - start) },
  };
}

// Cloudflare groups these by request ID. Spans may overlap; their sum isn't
// wall time. Operations are fixed endpoint/feature names, never search input,
// request bodies, customer IDs or provider error messages.
export async function timeSearch<T>(
  stage:
    | "provider"
    | "credits"
    | "cache_read"
    | "cache_write"
    | "results"
    | "persist",
  operation: string,
  run: () => Promise<T>,
): Promise<T> {
  const start = performance.now();
  let returned = false;
  try {
    const result = await run();
    returned = true;
    return result;
  } finally {
    const durationMs = Math.round(performance.now() - start);
    recordTiming(stage, operation, start, durationMs);
    console.info("search.timing", {
      event: "search.timing",
      stage,
      operation,
      durationMs,
      // A provider can return an HTTP 200 envelope with a failed task. This
      // measures transport; the results span records application errors.
      outcome: returned ? "returned" : "threw",
    });
  }
}

function recordTiming(
  stage: string,
  operation: string,
  start: number,
  durationMs: number,
) {
  const search = keywordTimings.getStore();
  if (!search || stage === "results") return;
  const { fields } = search;
  if (stage !== "provider") {
    const field = `${stage}_max_ms`;
    fields[field] = Math.max(fields[field] ?? 0, durationMs);
    return;
  }
  const name = providerFields.get(operation);
  if (!name) return;
  if (name === "rankings_poll")
    fields.rankings_polls = (fields.rankings_polls ?? 0) + 1;
  // Report the slowest batch with its own offset. Logs retain every call.
  if (durationMs <= (fields[`${name}_ms`] ?? -1)) return;
  fields[`${name}_ms`] = durationMs;
  fields[`${name}_start_ms`] = Math.round(start - search.start);
}
