import { z } from "zod";
import { AppError } from "@/server/lib/errors";

// Firecrawl (https://firecrawl.dev) serves part of DataForSEO through its
// Alexandria catalog, billed in Firecrawl credits, so a self-hoster who
// already pays for Firecrawl can run keyword, SERP and backlink research
// without a DataForSEO account. Alexandria takes one task as named options and
// answers with DataForSEO's own envelope, so only the request changes. Paths it
// doesn't serve (rank tracking's task_post, AI mentions, local SEO,
// Lighthouse) go to the deployment's other DataForSEO route, if it has one.

const DATAFORSEO_BASE = "https://api.dataforseo.com/v3/";
const FIRECRAWL_SCRAPE_URL = "https://api.firecrawl.dev/v2/scrape";

/** DataForSEO path -> Alexandria capability, for the calls OpenSEO makes. */
const CAPABILITIES: Record<string, string> = {
  "serp/google/organic/live/advanced": "serp/google-organic",
  "keywords_data/google_ads/search_volume/live": "keywords/search-volume",
  "dataforseo_labs/google/keyword_suggestions/live": "keywords/suggestions",
  "dataforseo_labs/google/keyword_ideas/live": "keywords/ideas",
  "dataforseo_labs/google/domain_rank_overview/live": "domains/overview",
  "dataforseo_labs/google/ranked_keywords/live": "domains/ranked-keywords",
  "backlinks/summary/live": "backlinks/summary",
  "backlinks/backlinks/live": "backlinks/list",
  "backlinks/referring_domains/live": "backlinks/referring-domains",
};

// Alexandria takes DataForSEO's filter arrays as JSON text.
const JSON_TEXT_OPTIONS = new Set(["filters", "backlinks_filters"]);
// Flags Alexandria doesn't take. Off is DataForSEO's default, so leaving one
// out when it is off asks for the same thing; on, the call can't go this way.
const DEFAULT_OFF_OPTIONS = new Set(["include_clickstream_data"]);

const alexandriaResultSchema = z.object({
  data: z.object({
    alexandria: z
      .array(
        z.object({
          data: z.looseObject({ tasks: z.array(z.looseObject({})) }).optional(),
          error: z
            .object({
              code: z.string(),
              message: z.string(),
              status: z.number().optional(),
              requiresAction: z.object({ url: z.string() }).optional(),
            })
            .optional(),
        }),
      )
      .length(1),
  }),
});

type AlexandriaCall = {
  provider: "dataforseo";
  capability: string;
  options: Record<string, unknown>;
};

/** The Alexandria call for a DataForSEO request, or null if it has none. */
function alexandriaCallFor(
  dataforseoUrl: string,
  body: RequestInit["body"],
): AlexandriaCall | null {
  if (!dataforseoUrl.startsWith(DATAFORSEO_BASE)) return null;
  const capability = CAPABILITIES[dataforseoUrl.slice(DATAFORSEO_BASE.length)];
  if (!capability || typeof body !== "string") return null;
  const tasks: unknown = JSON.parse(body);
  // Alexandria runs one task per call; OpenSEO posts one to these paths.
  if (!Array.isArray(tasks) || tasks.length !== 1) return null;
  const task: unknown = tasks[0];
  if (typeof task !== "object" || task === null) return null;

  const options: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(task)) {
    if (DEFAULT_OFF_OPTIONS.has(name)) {
      if (value === true) return null;
      continue;
    }
    options[name] =
      JSON_TEXT_OPTIONS.has(name) && Array.isArray(value)
        ? JSON.stringify(value)
        : value;
  }
  return { provider: "dataforseo", capability, options };
}

/** An error Firecrawl gave for a call it didn't run, as OpenSEO's error. */
function firecrawlRefusalError(
  status: number,
  message: string,
  details: Record<string, string>,
) {
  // Not reportable and so not logged by the error handlers: warn so the
  // self-hoster finds Firecrawl's own words in the server log.
  console.warn("firecrawl.refused", { event: "firecrawl.refused", ...details });
  if (status === 401 || status === 403) {
    return new AppError(
      "DATAFORSEO_AUTH_FAILED",
      "Firecrawl refused FIRECRAWL_API_KEY. Check the key at https://firecrawl.dev/app/api-keys.",
      details,
    );
  }
  if (status === 402) {
    return new AppError(
      "UPSTREAM_UNAVAILABLE",
      "Your Firecrawl credits have run out. Add credits at https://firecrawl.dev/app to keep using SEO data.",
      details,
    );
  }
  if (status === 429) return new AppError("RATE_LIMITED", message, details);
  return new AppError("UPSTREAM_UNAVAILABLE", message, details);
}

/**
 * A fetch that takes DataForSEO URLs and serves the ones Firecrawl's
 * Alexandria catalog covers through Firecrawl, sent with `firecrawlFetch`
 * (which puts the Firecrawl key on the call). The rest go to `fallback`, the
 * deployment's DataForSEO key or treg token; without one they fail with an
 * error that says which key would serve them.
 */
export function createFirecrawlDataforseoFetch(
  firecrawlFetch: typeof fetch,
  fallback: typeof fetch | null,
): typeof fetch {
  const viaFallback = (
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    path: string,
  ) => {
    if (fallback) return fallback(input, init);
    throw new AppError(
      "INTERNAL_ERROR",
      `Firecrawl doesn't serve DataForSEO's ${path}. Set DATAFORSEO_API_KEY or TREG_API_TOKEN to use this feature.`,
      { provider: "firecrawl", providerPath: path },
    );
  };

  return async (input, init) => {
    const rawUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const path = new URL(rawUrl).pathname;
    const call = alexandriaCallFor(rawUrl, init?.body);
    if (!call) return viaFallback(input, init, path);

    // A fresh header set: the caller's Accept-Encoding: gzip is for
    // DataForSEO, and the Docker edition's runtime would leave the body
    // compressed.
    const response = await firecrawlFetch(FIRECRAWL_SCRAPE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ alexandria: call }),
      signal: init?.signal,
    });
    const details = {
      provider: "firecrawl",
      providerPath: path,
      capability: call.capability,
    };
    // An unknown capability: Alexandria no longer serves it.
    if (response.status === 404) return viaFallback(input, init, path);
    if ([401, 402, 403].includes(response.status)) {
      const text = await response.text();
      throw firecrawlRefusalError(response.status, text.slice(0, 300), {
        ...details,
        providerStatus: String(response.status),
      });
    }
    // 429 and 5xx go through the DataForSEO error ladder (retry later).
    if (!response.ok) return response;

    const result = alexandriaResultSchema.parse(await response.json()).data
      .alexandria[0];
    if (result.error) {
      const { code, message, status = 500, requiresAction } = result.error;
      const errorDetails = { ...details, firecrawlCode: code };
      if (requiresAction) {
        // The team hasn't accepted the provider's terms; only an admin can.
        throw new AppError(
          "AUTH_CONFIG_MISSING",
          `Firecrawl needs an admin of your Firecrawl team to accept DataForSEO's terms at ${requiresAction.url}.`,
          errorDetails,
        );
      }
      // Options Alexandria doesn't take: nothing ran or was billed, so the
      // other route can serve the call as sent.
      if (status === 400) {
        if (fallback) return fallback(input, init);
        throw new AppError(
          "INTERNAL_ERROR",
          `Firecrawl can't serve this DataForSEO call (${message}). Set DATAFORSEO_API_KEY or TREG_API_TOKEN to use this feature.`,
          errorDetails,
        );
      }
      throw firecrawlRefusalError(status, message, errorDetails);
    }
    if (!result.data) {
      throw new AppError(
        "UPSTREAM_UNAVAILABLE",
        "Firecrawl returned no DataForSEO data.",
        details,
      );
    }
    // Firecrawl bills in its own credits and leaves out DataForSEO's dollar
    // cost. Only hosted mode meters that cost, and it never takes this route
    // (provider-access.ts), so 0 just satisfies the envelope.
    const envelope = {
      ...result.data,
      cost: 0,
      tasks: result.data.tasks.map((task) => ({ cost: 0, ...task })),
    };
    return Response.json(envelope);
  };
}
