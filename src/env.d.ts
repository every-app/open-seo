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

    // Durable Object backing the SAM in-app agent (see wrangler.jsonc).
    SAM_CHAT: DurableObjectNamespace;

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
    LOOPS_TRANSACTIONAL_ACCOUNT_DELETION_ID?: string;
    POSTHOG_PROJECT_ID?: string;
    POSTHOG_ACCOUNT_DELETION_API_KEY?: string;

    // Cloudflare Turnstile — signup captcha (hosted only). Secret verifies
    // tokens server-side; site key is public and inlined into the client build.
    TURNSTILE_SECRET_KEY?: string;
    TURNSTILE_SITE_KEY?: string;

    // DataForSEO API Basic auth value (base64 of login:password)
    DATAFORSEO_API_KEY: string;
    // Alternative to DATAFORSEO_API_KEY: buy DataForSEO calls through treg.to.
    TREG_API_TOKEN?: string;
    LOCAL_RANK_WORKFLOW: Workflow<
      Parameters<
        // oxlint-disable-next-line typescript-eslint/consistent-type-imports -- preserve ambient Env augmentation
        import("./server").LocalRankWorkflow["run"]
      >[0]["payload"]
    >;
    AI_VISIBILITY_WORKFLOW: Workflow<
      (
        | { runId: string }
        | { setupProjectId: string; runSeededTracking?: boolean }
      ) & {
        customer: {
          organizationId: string;
          userId: string;
          userEmail: string;
          projectId?: string;
        };
      }
    >;

    // Google Cloud API key for Chrome UX Report and PageSpeed Insights (Core
    // Web Vitals field data). Optional; the tools explain how to set it.
    GOOGLE_API_KEY?: string;
    // OpenRouter API key for the SAM in-app chat agent.
    OPENROUTER_API_KEY?: string;
    // Optional base URL to use another OpenRouter-compatible provider.
    OPENROUTER_BASE_URL?: string;
    // Optional OpenRouter model slug override (defaults in openrouter.ts).
    OPENROUTER_MODEL?: string;
    // Content-guideline judge (audit worker). All optional: without a key the
    // phase judges with the Workers AI decision model alone.
    GUIDELINES_API_KEY?: string;
    GUIDELINES_MODEL?: string;
    GUIDELINES_BASE_URL?: string;
    GUIDELINES_JUDGE?: string;
    // AI Gateway the decision model is routed through (unified billing
    // requires an authenticated gateway).
    AI_GATEWAY_ID?: string;
    // Route to the decision model: "classifier" (default), "gateway" or "none".
    GUIDELINES_DECISION_MODEL?: string;
    // Optional classifier.dev workspace/Pro key, for higher rate limits.
    CLASSIFIER_API_KEY?: string;
  }
}

interface ImportMetaEnv {
  readonly AUTH_MODE?:
    | "cloudflare_access"
    | "local_noauth"
    | "hosted"
    | "password"
    | "everyapp";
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
