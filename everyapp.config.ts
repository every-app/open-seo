/**
 * OpenSEO on an Every App gateway (AUTH_MODE=everyapp). The gateway signs
 * people in and decides who may open OpenSEO, serves its MCP tools on the
 * gateway's one connector, and holds the DataForSEO (or treg), Context and
 * OpenRouter keys, so a deploy needs no OpenSEO settings to open (its own two:
 * CRAWLER_ACCESS_SECRET, which the deploy generates, and OPENROUTER_MODEL,
 * an optional feature, below). See
 * docs/maintainers/every-app.md.
 *
 * D1 and KV, one organization (EVERY_APP_ORG_ID, set by the deploy).
 *
 *   pnpm dev:everyapp       # local, behind a gateway-lite with a dev user
 *   pnpm everyapp install https://github.com/every-app/open-seo
 *                           # onto your Gateway, from an Every App checkout
 */
const useWorkersAi = process.env.OPENSEO_AI_PROVIDER === "workers-ai";

export default {
  id: "openseo",
  name: "OpenSEO",
  description: "SEO research you pay for by use, not by the month.",
  icon: "/everyapp-icon.svg",
  // wrangler.jsonc's, so every build of OpenSEO runs on the same runtime.
  compatibilityDate: "2025-09-02",
  resources: {
    ...(useWorkersAi ? { ai: ["AI"] } : {}),
    d1: ["DB"],
    kv: ["KV"],
    durableObjects: [
      // Kept for erasing legacy transcripts when a project is deleted.
      { name: "SAM_CHAT", className: "SamChatAgent" },
      // Each audit's crawl state, private to the audit Worker.
      {
        name: "AUDIT_SCRATCHPAD",
        className: "AuditScratchpad",
        worker: "audit",
      },
    ],
    workflows: [
      { name: "RANK_CHECK_WORKFLOW", className: "RankCheckWorkflow" },
      { name: "AI_VISIBILITY_WORKFLOW", className: "AiVisibilityWorkflow" },
      { name: "LOCAL_RANK_WORKFLOW", className: "LocalRankWorkflow" },
      {
        name: "SEARCH_NOTIFICATIONS_WORKFLOW",
        className: "SearchNotificationsWorkflow",
      },
      {
        name: "SITE_AUDIT_WORKFLOW",
        className: "SiteAuditWorkflow",
        worker: "audit",
      },
    ],
  },
  // The site-audit engine (src/audit-worker.ts), on an isolate of its own
  // as the open-seo-audit Worker elsewhere. The app reaches it through
  // AUDIT_ENGINE and SITE_AUDIT_WORKFLOW.
  workers: [{ name: "audit", binding: "AUDIT_ENGINE" }],
  // `config` names the drizzle config the deploy's schema check runs
  // drizzle-kit generate with; there is no drizzle.config.ts at the root
  // (the Postgres and remote-D1 configs sit beside this one).
  migrations: {
    engine: "drizzle",
    dir: "drizzle/sqlite",
    config: "drizzle/sqlite.config.ts",
    binding: "DB",
  },
  // What the gateway must hold before OpenSEO opens. What it may hold
  // (the feature says what is missing where it is used) is listed in an
  // optional feature too, under `features`. `why` is for whoever sets it.
  // Through the gateway's AI proxy and its OPENROUTER_API_KEY.
  providers: useWorkersAi
    ? []
    : [
        {
          id: "openrouter",
          why: "Prompt suggestions and website research run on it.",
        },
      ],
  // What OpenSEO calls through the gateway with keys only the gateway holds
  // (integrationFetch). An approval covers the app; every call counts
  // against the install's organization (src/server/lib/gateway-attribution.ts).
  capabilities: {
    // SEO data needs one of these two, so neither is required: each is an
    // optional feature below, and without both every SEO data page says
    // how to set one (src/server/lib/provider-access.ts).
    dataforseo: {
      access: "read",
      why: "Keyword, SERP, backlink, local business and AI answer data, including scheduled rank checks. The value is `login:password` from the DataForSEO dashboard, or its base64.",
    },
    // DataForSEO's calls bought from treg's prepaid balance, for a gateway
    // without a DataForSEO account (src/server/lib/dataforseo/treg.ts).
    treg: {
      access: "read",
      why: "The same SEO data from DataForSEO, bought per call from a treg balance, for a gateway without a DataForSEO key.",
    },
    // Audits run without it: the "Render JavaScript" option says an admin
    // sets it (src/server/lib/audit/rendering-policy.ts). The web research
    // MCP tools answer with a setup note without it (lib/context).
    context: {
      access: "read",
      why: "Renders JavaScript-heavy pages in site audits and powers the web research MCP tools (search, scraping, crawling, news, brands, styleguides, companies, and people).",
    },
    // The gateway holds the Google client and each member's connection to
    // OpenSEO, made from OpenSEO's Connect button; Search Console and GA4
    // reads go through it with a member's token (src/server/features/
    // google/gatewayGoogle.ts). Google's own scopes, read only; the gateway
    // adds the identity scopes and refuses a token carrying more. Without
    // a Google client the Google cards say so.
    "google-workspace": {
      scopes: ["webmasters.readonly", "analytics.readonly"],
      why: "Search Console and GA4 reads for your sites, with the Google account you connect in OpenSEO.",
    },
    // The gateway's one PostHog key reads every project's analytics
    // (src/server/features/analytics/gatewayAnalytics.ts). HogQL queries are
    // POSTs, which the gateway counts as write; the key's own scopes keep it
    // read only.
    posthog: {
      access: "write",
      why: "PostHog analytics for your sites: organic traffic, landing pages and conversions, read with HogQL queries (POST requests).",
    },
    // The gateway's one Umami key reads every project's website, on Umami
    // Cloud or the self-hosted host UMAMI_HOST names. Every read is a GET.
    umami: {
      access: "read",
      why: "Umami analytics for your sites: organic traffic, landing pages and custom events.",
    },
    // The gateway's one Plausible key reads every project's site, on
    // Plausible Cloud or the Community Edition host PLAUSIBLE_HOST names.
    // Stats queries are POSTs, which the gateway counts as write; a Stats API
    // key only reads.
    plausible: {
      access: "write",
      why: "Plausible analytics for your sites: organic traffic, landing pages and goals, read with Stats API queries (POST requests).",
    },
  },
  // OpenSEO's own, on its Workers (`pnpm everyapp secret set <NAME> --app
  // openseo`). The deploy generates CRAWLER_ACCESS_SECRET when it's unset.
  secrets: [
    {
      name: "CRAWLER_ACCESS_SECRET",
      generate: true,
      why: "Encrypts the Shopify crawler-access signatures that audits of protected stores send.",
    },
  ],
  // Optional, each all or nothing: OpenSEO opens without them.
  features: {
    dataforseo: {
      name: "DataForSEO",
      why: "Keyword, SERP, backlink, local business and AI answer data, including scheduled rank checks. Set this or treg.",
      steps: [
        "Request API credentials at https://app.dataforseo.com/api-access",
        "The value is your API login and password as `login:password`, or its base64.",
      ],
      capabilities: ["dataforseo"],
    },
    // Used only when the gateway has no DataForSEO key.
    treg: {
      name: "treg",
      why: "The same SEO data without a DataForSEO account, bought per call from a prepaid treg balance. Set this or DataForSEO.",
      steps: ["Create a team at https://treg.to and copy its API token."],
      capabilities: ["treg"],
    },
    // Audits run without it: the "Render JavaScript" option says an admin
    // sets it (src/server/lib/audit/rendering-policy.ts).
    rendering: {
      name: "JavaScript rendering",
      why: "Renders JavaScript-heavy pages in site audits and powers the web research MCP tools (search, scraping, crawling, news, brands, styleguides, companies, and people).",
      steps: [
        "Create a Context account and copy its API key: https://www.context.dev",
      ],
      capabilities: ["context"],
    },
    // Without a key Local SEO maps say Google Maps is not configured and
    // reports draw the grid without a basemap
    // (src/server/features/local-seo/services/GoogleMapsService.ts).
    maps: {
      name: "Google Maps",
      why: "Draws the Google basemap behind Local SEO rank grids and in reports. Optionally shows the city at each grid center.",
      steps: [
        "Enable billing and the Map Tiles API: https://console.cloud.google.com/apis/library/tile.googleapis.com",
        "For grid cities, also enable the Geocoding API and set a daily quota. Google bills these lookups separately.",
        "Restrict the key to the APIs you enabled: https://console.cloud.google.com/apis/credentials",
      ],
      secrets: [
        {
          name: "GOOGLE_MAPS_API_KEY",
          how: "The Map Tiles API key from Google Cloud: https://console.cloud.google.com/apis/credentials",
        },
      ],
    },
    // Without a Google client the Google cards say so.
    google: {
      name: "Search Console and GA4",
      why: "Search Console and GA4 reads for your sites, with the Google account each member connects in OpenSEO.",
      steps: [
        "Enable the Search Console API: https://console.cloud.google.com/apis/library/searchconsole.googleapis.com",
        "Enable the Analytics Admin and Data APIs: https://console.cloud.google.com/apis/library/analyticsadmin.googleapis.com and https://console.cloud.google.com/apis/library/analyticsdata.googleapis.com",
        "Create an OAuth client of type Web application: https://console.cloud.google.com/apis/credentials",
        "Redirect URI: {gatewayUrl}/connect/google-workspace/callback. Consent screen scopes: webmasters.readonly and analytics.readonly.",
      ],
      capabilities: ["google-workspace"],
    },
    // Without a key the PostHog card says so.
    posthog: {
      name: "PostHog",
      why: "PostHog analytics for your sites on the dashboard and in agents' reports.",
      steps: [
        "Create a personal API key with the project:read and query:read scopes, in the region your PostHog projects live in: https://us.posthog.com/settings/user-api-keys (or eu.posthog.com).",
      ],
      capabilities: ["posthog"],
    },
    // Without a key the Umami card says so.
    umami: {
      name: "Umami",
      why: "Umami analytics for your sites on the dashboard and in agents' reports.",
      steps: [
        "Sign in to Umami as a user who can view your websites (view-only is enough), open Settings, API keys, and create a key. Self-hosted Umami needs version 3.4 or later.",
        "Set UMAMI_HOST to your self-hosted Umami's host, such as umami.example.com, or to api.umami.is for Umami Cloud.",
      ],
      capabilities: ["umami"],
    },
    // Without a key the Plausible card says so.
    plausible: {
      name: "Plausible",
      why: "Plausible analytics for your sites on the dashboard and in agents' reports.",
      steps: [
        "In Plausible, open Account settings, API keys, and create a Stats API key. On Plausible Cloud the Stats API needs the Business plan; Community Edition needs version 3.0 or later.",
        "Set PLAUSIBLE_HOST to your Community Edition's host, such as plausible.example.com, or to plausible.io for Plausible Cloud.",
      ],
      capabilities: ["plausible"],
    },
    // Without it the default in src/server/lib/openrouter.ts is used.
    model: {
      name: "OpenRouter model",
      why: "Picks the model for AI Visibility prompt suggestions and website research. The agent also uses this model unless you set an agent model.",
      secrets: [
        {
          name: "OPENROUTER_MODEL",
          how: "An OpenRouter model id, e.g. ~openai/gpt-luna-latest: https://openrouter.ai/models",
        },
      ],
    },
    "agent-model": {
      name: "Agent model",
      why: "Agent chat and suggested questions use the latest GPT Luna unless you set either model.",
      secrets: [
        {
          name: "AGENT_MODEL",
          how: "An OpenRouter model ID that supports tools and streaming.",
        },
      ],
    },
  },
  // Both Workers, from cloudflare.config.ts and vite-plugin-every-app.ts.
  build: "pnpm build:report-widgets && AUTH_MODE=everyapp pnpm exec vite build",
  dev: "pnpm build:report-widgets && AUTH_MODE=everyapp pnpm exec vite dev --host 127.0.0.1",
  // Every member opens OpenSEO once it is installed, like the other three
  // launch apps (OpenCRM, OpenAnalytics, Agentic Inbox): the documented
  // default for them. Without it a fresh install opens to owners and admins
  // only, and an admin grants the rest by hand.
  access: "everyone",
  // App pages require a signed-in member. The gateway's tool calls
  // carry their own signed tokens.
  public: [],
} as const;
