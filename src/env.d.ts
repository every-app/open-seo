// Custom environment variable type definitions
// These extend the auto-generated Env interface from worker-configuration.d.ts

declare namespace Cloudflare {
  interface Env {
    R2: R2Bucket;
    // Browser Run binding for site-audit JavaScript rendering, audit worker
    // only. Inline import preserves the ambient Env augmentation.
    // oxlint-disable-next-line typescript-eslint/consistent-type-imports
    BROWSER?: import("@cloudflare/workers-types").BrowserRun;
    // Context.dev key: the rendering fallback when Browser Run fails or is
    // blocked, and the only renderer on Docker.
    CONTEXT_API_KEY?: string;
    OAUTH_KV: KVNamespace;
    // Hosted rank checks and scheduled AI visibility share a consumer pool.
    // oxlint-disable-next-line typescript-eslint/consistent-type-imports
    SCHEDULED_CLORO?: Queue<import("./server/lib/cloro/scheduled").CloroJob>;
    CLORO_SLOTS?: DurableObjectNamespace<
      // oxlint-disable-next-line typescript-eslint/consistent-type-imports
      import("./server/lib/cloro/CloroSlots").CloroSlots
    >;

    AGENT_TURN: DurableObjectNamespace<
      // oxlint-disable-next-line typescript-eslint/consistent-type-imports
      import("./server/features/agent/AgentTurn").AgentTurn
    >;

    // Legacy transcripts can only be erased.
    SAM_CHAT: DurableObjectNamespace<
      // oxlint-disable-next-line typescript-eslint/consistent-type-imports
      import("./server/account-deletion/RetiredChatStorage").RetiredChatStorage
    >;

    // Durable Object holding per-audit crawl scratch state (frontier, link
    // edges, page mirror). Bound ONLY in the open-seo-audit aux worker;
    // untyped here — getAuditScratchpad narrows the stub.
    AUDIT_SCRATCHPAD: DurableObjectNamespace;

    // Service binding to the audit worker's AuditEngine entrypoint (cancel +
    // account-deletion erasure of scratchpad state). The inline import() is required: a
    // top-level import would turn this ambient file into a module and break
    // the global augmentation.
    // oxlint-disable-next-line typescript-eslint/consistent-type-imports
    AUDIT_ENGINE: Service<typeof import("./audit-worker").default>;

    AUTH_MODE?:
      | "cloudflare_access"
      | "local_noauth"
      | "hosted"
      | "password"
      | "everyapp";
    BYPASS_EMAIL_VERIFICATION?: string;

    // AUTH_MODE=everyapp: OpenSEO behind an Every App gateway. The deploy
    // (`everyapp deploy`) sets the identity keys, the app id the tokens
    // must name, and the binding through which the gateway calls DataForSEO
    // and OpenRouter with keys only it holds. `everyapp dev` sets the dev
    // keys; EVERYAPP_DEV accepts them, in local dev only.
    EVERYAPP_APP_ID?: string;
    EVERYAPP_IDENTITY_PUBLIC_KEYS?: string;
    EVERYAPP_IDENTITY_ISSUER?: string;
    EVERYAPP_DEV?: string;
    EVERY_APP_GATEWAY?: Fetcher;
    // Set by `everyapp install`/`deploy`: the organization this install is
    // pinned to. Unset only under `everyapp dev`.
    EVERY_APP_ORG_ID?: string;
    GATEWAY_URL?: string;
    // The Worker's name, which the gateway mints every identity for (`aud`).
    EVERYAPP_AUDIENCE?: string;
    TEAM_DOMAIN?: string;
    POLICY_AUD?: string;
    // Flagship app holding our feature flags (src/server/lib/featureFlags.ts).
    // Bound only on hosted production; everywhere else every flag reads off.
    // oxlint-disable-next-line typescript-eslint/consistent-type-imports
    FLAGS?: import("@cloudflare/workers-types").Flagship;
    POSTHOG_PUBLIC_KEY?: string;
    POSTHOG_HOST?: string;
    BETTER_AUTH_SECRET?: string;
    BETTER_AUTH_URL?: string;
    // Encrypts saved Shopify crawler signatures. Kept separate from
    // BETTER_AUTH_SECRET so the audit worker never holds the auth secret.
    CRAWLER_ACCESS_SECRET?: string;
    // Private Ed25519 JWK that signs site audit requests (Web Bot Auth). Hosted
    // only; unset sends unsigned requests.
    WEB_BOT_AUTH_JWK?: string;
    // Stripe Projects provider (hosted only). The signing secret checks the
    // legacy HMAC signature; the Stripe API key fetches the public keys that
    // check the current one. With neither set the provider is off.
    STRIPE_PROJECTS_SIGNING_SECRET?: string;
    STRIPE_PROJECTS_API_KEY?: string;
    // Where the public keys come from. Only set in local testing; defaults to
    // https://api.stripe.com.
    STRIPE_PROJECTS_API_BASE_URL?: string;
    // Our staff's site (hosted only; src/server/features/staff). The address,
    // and the audience tag of the Cloudflare Access application in front of it.
    // Also needs TEAM_DOMAIN.
    STAFF_HOST?: string;
    STAFF_ACCESS_AUD?: string;
    DATABASE_PROVIDER?: "d1" | "postgres";
    HYPERDRIVE?: {
      connectionString: string;
    };
    GOOGLE_CLIENT_ID?: string;
    GOOGLE_CLIENT_SECRET?: string;
    GOOGLE_MAPS_API_KEY?: string;
    // Sign in with ChatGPT (hosted only, optional). The client ID is public
    // and inlined into the client build, which shows the button only when it
    // is set. Only a client OpenAI registered as confidential has a secret.
    OPENAI_SIWC_CLIENT_ID?: string;
    OPENAI_SIWC_CLIENT_SECRET?: string;
    LOOPS_API_KEY?: string;
    LOOPS_TRANSACTIONAL_VERIFY_EMAIL_ID?: string;
    LOOPS_TRANSACTIONAL_RESET_PASSWORD_ID?: string;
    LOOPS_TRANSACTIONAL_INVITATION_ID?: string;
    // Loops mailing list for product-update emails (hosted only). Unset skips
    // the list sync with a warning.
    LOOPS_PRODUCT_UPDATES_LIST_ID?: string;
    AUTUMN_SECRET_KEY?: string;
    AUTUMN_WEBHOOK_SECRET?: string;
    // Dub referral conversion tracking (hosted only); all Dub code no-ops
    // when unset.
    DUB_API_KEY?: string;
    // Meta ad signup attribution via the Conversions API (hosted only); no-ops
    // unless both are set.
    META_PIXEL_ID?: string;
    META_CONVERSIONS_API_TOKEN?: string;
    // Self-serve account deletion (hosted only): the Loops template that
    // confirms the request, and a PostHog personal API key (person read and
    // write) with its project ID to delete the person's analytics.
    // POSTHOG_API_HOST is PostHog's app host (e.g. https://eu.posthog.com),
    // read only when POSTHOG_HOST is a reverse proxy; unset means US cloud.
    LOOPS_TRANSACTIONAL_ACCOUNT_DELETION_ID?: string;
    // Tells the owner a scheduled deletion was undone. Unset turns "Keep my
    // account" off.
    LOOPS_TRANSACTIONAL_ACCOUNT_KEPT_ID?: string;
    // The weekly Search Console report (hosted only). Unset sends nothing.
    LOOPS_WEEKLY_REPORT_EVENT_NAME?: string;
    // Loops webhook signing secret (`whsec_...`, hosted only). Unset rejects
    // webhook calls.
    LOOPS_WEBHOOK_SECRET?: string;
    POSTHOG_PROJECT_ID?: string;
    POSTHOG_API_HOST?: string;
    POSTHOG_ACCOUNT_DELETION_API_KEY?: string;

    // Cloudflare Turnstile — signup captcha (hosted only). Secret verifies
    // tokens server-side; site key is public and inlined into the client build.
    TURNSTILE_SECRET_KEY?: string;
    TURNSTILE_SITE_KEY?: string;

    // DataForSEO API Basic auth value (base64 of login:password)
    DATAFORSEO_API_KEY: string;
    // Alternative to DATAFORSEO_API_KEY: buy DataForSEO calls through treg.to.
    TREG_API_TOKEN?: string;
    // Hosted production uses Flagship. Other deployments opt in separately.
    CLORO_API_KEY?: string;
    SERP_PROVIDER?: "dataforseo" | "cloro";
    AI_VISIBILITY_PROVIDER?: "dataforseo" | "cloro";
    LOCAL_RANK_WORKFLOW: Workflow<
      Parameters<
        // oxlint-disable-next-line typescript-eslint/consistent-type-imports -- preserve ambient Env augmentation
        import("./server").LocalRankWorkflow["run"]
      >[0]["payload"]
    >;
    SEARCH_NOTIFICATIONS_WORKFLOW: Workflow<
      Parameters<
        // oxlint-disable-next-line typescript-eslint/consistent-type-imports -- preserve ambient Env augmentation
        import("./server").SearchNotificationsWorkflow["run"]
      >[0]["payload"]
    >;
    WEEKLY_REPORT_WORKFLOW?: Workflow<
      Parameters<
        // oxlint-disable-next-line typescript-eslint/consistent-type-imports -- preserve ambient Env augmentation
        import("./server").WeeklyReportWorkflow["run"]
      >[0]["payload"]
    >;
    AI_VISIBILITY_WORKFLOW: Workflow<
      Parameters<
        // oxlint-disable-next-line typescript-eslint/consistent-type-imports -- preserve ambient Env augmentation
        import("./server").AiVisibilityWorkflow["run"]
      >[0]["payload"]
    >;

    // OpenRouter API key for website research and AI visibility. Optional
    // with OPENROUTER_BASE_URL: your own server usually checks no key.
    OPENROUTER_API_KEY?: string;
    // Optional base URL of your own OpenAI-compatible server (Ollama,
    // vLLM, LM Studio, LiteLLM). It serves its own model names, so set
    // OPENROUTER_MODEL with it.
    OPENROUTER_BASE_URL?: string;
    // Model override: an OpenRouter slug, or one your OPENROUTER_BASE_URL
    // server serves. Unset on OpenRouter, the default applies (openrouter.ts).
    OPENROUTER_MODEL?: string;
    AGENT_MODEL?: string;
  }
}

interface ImportMetaEnv {
  readonly AUTH_MODE?:
    | "cloudflare_access"
    | "local_noauth"
    | "hosted"
    | "password"
    | "everyapp";
  // When this build was made; set in vite.config.ts.
  readonly BUILD_ID: string;
  readonly DATABASE_PROVIDER?: "d1" | "postgres";
  readonly BYPASS_EMAIL_VERIFICATION?: string;
  readonly POSTHOG_PUBLIC_KEY?: string;
  readonly POSTHOG_HOST?: string;
  readonly TURNSTILE_SITE_KEY?: string;
  readonly OPENAI_SIWC_CLIENT_ID?: string;
  readonly VITE_E2E_DOMAIN_FIXTURES?: string;
  readonly VITE_E2E_KEYWORD_FIXTURES?: string;
  readonly VITE_OPENSEO_LEGACY_DOCKER?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "*.md?raw" {
  const content: string;
  export default content;
}
