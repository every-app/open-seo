/* eslint-disable max-lines -- the one production stack: every Worker, binding, var and secret is declared here */
import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as CfWorkers from "@distilled.cloud/cloudflare/workers";
import * as ZeroTrust from "@distilled.cloud/cloudflare/zero-trust";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import { Redacted } from "effect";
import { unstable_readConfig } from "wrangler";
import { z } from "zod";
import { CLORO_SCHEDULED_CONCURRENCY } from "../../src/server/lib/cloro/queueLimits.ts";
import {
  emailAccessGate,
  HOSTED_PROD_STAGE,
  readWorkersSubdomain,
  requireAllowedEmails,
  workerName,
} from "./alchemy.access.ts";

// Preview hostnames are `open-seo-<stage>.<WORKERS_SUBDOMAIN>` — the naming
// lives in alchemy.access.ts, shared with the Access wildcard the security
// boundary depends on.

// Alchemy v2 stack for SaaS deployments — previews, prod, and Cloudflare
// self-hosting. Stage semantics, security model, and credentials are
// documented once in docs/maintainers/preview-deployments.md.
//
// - Any stage except "hosted-prod": fresh stage-suffixed resources. Previews
//   deploy via `pnpm deploy:preview --stage <name>`; self-hosters via
//   `pnpm deploy:selfhost` (stage "selfhost", no flag to pass).
// - Stage "hosted-prod": names the EXISTING openseo.so production resources
//   so `--adopt` imports them. Deployed only by the manual GitHub workflow
//   (.github/workflows/deploy-production.yml), which supplies secrets from
//   the GitHub `production` environment.
//
// Local dev and Docker self-host do NOT use this stack (wrangler.jsonc +
// @cloudflare/vite-plugin). This stack deploys the PREBUILT `vite build`
// output — Alchemy never runs Vite.

// The worker's runtime contract — compatibility date/flags, crons,
// observability, placement, DO/workflow classes — has one source of truth:
// wrangler.jsonc (what local dev and Docker self-host already run). Only
// stage-dependent values (names, domains, env, and prod's placement override)
// live in this file.
// unstable_readConfig ships types too loose to lint; validate what we consume.
const wrangler = z
  .object({
    compatibility_date: z.string(),
    compatibility_flags: z.array(z.string()),
    triggers: z.object({ crons: z.array(z.string()) }),
    observability: z
      .object({
        enabled: z.boolean().optional(),
        traces: z.object({ enabled: z.boolean().optional() }).optional(),
      })
      .optional(),
    placement: z.object({ mode: z.enum(["off", "smart"]) }).optional(),
    durable_objects: z.object({
      bindings: z.array(z.object({ name: z.string(), class_name: z.string() })),
    }),
    workflows: z.array(
      z.object({
        binding: z.string(),
        name: z.string(),
        class_name: z.string(),
        // Set when the workflow class lives in the open-seo-audit aux
        // worker; alchemy substitutes the stage-suffixed worker name below.
        script_name: z.string().optional(),
      }),
    ),
  })
  .parse(unstable_readConfig({ config: "wrangler.jsonc" }));

// Physical names of the wrangler-era production resources (see git history of
// wrangler.jsonc). Adoption matches on these exact names/titles.
const PROD_NAMES = {
  d1: "open-seo",
  r2: "open-seo",
  kv: "every-super-seo",
  oauthKv: "OAUTH_KV",
} as const;

const makeResources = (stage: string, usesD1: boolean) => {
  const prod = stage === HOSTED_PROD_STAGE;
  // Prod adopts the LIVE resources; retain makes `alchemy destroy --stage
  // hosted-prod` (or an orphaning refactor) forget state instead of deleting
  // them.
  const keep = Alchemy.RemovalPolicy.retain(prod);
  return {
    // Postgres deploys never touch D1: no database, binding, or SQLite
    // migrations. Dropping it forgets (never deletes) the retained prod D1.
    ...(usesD1
      ? {
          DB: Cloudflare.D1.Database("DB", {
            name: prod ? PROD_NAMES.d1 : `open-seo-db-${stage}`,
            // drizzle-generated SQL migrations; tracked in the same
            // wrangler-compatible table prod already uses.
            migrationsDir: "drizzle/sqlite",
            migrationsTable: "d1_migrations",
          }).pipe(keep),
        }
      : {}),
    R2: Cloudflare.R2.Bucket("R2", {
      name: prod ? PROD_NAMES.r2 : `open-seo-r2-${stage}`,
      // Expire cached DataForSEO responses. Prod's lifecycle rules are
      // dashboard-managed; its props stay omitted so alchemy leaves them be.
      ...(prod
        ? {}
        : {
            lifecycleRules: [
              {
                id: "dataforseo-cache-expiry",
                prefix: "dataforseo-cache/",
                deleteObjectsTransition: {
                  condition: { type: "Age", maxAge: 7 * 24 * 60 * 60 },
                },
              },
            ],
          }),
    }).pipe(keep),
    KV: Cloudflare.KV.Namespace("KV", {
      title: prod ? PROD_NAMES.kv : `open-seo-kv-${stage}`,
    }).pipe(keep),
    OAUTH_KV: Cloudflare.KV.Namespace("OAUTH_KV", {
      title: prod ? PROD_NAMES.oauthKv : `open-seo-oauth-kv-${stage}`,
    }).pipe(keep),
    // Feature flags (src/server/lib/featureFlags.ts), app worker and prod
    // only: every other stage, and every self-host, reads them all as off.
    // Alchemy owns just the app. The flags themselves are created and flipped
    // in the Cloudflare dashboard: a managed Flag resource would push its
    // declared state back over a flip made during an outage whenever a deploy
    // updated it.
    ...(prod
      ? {
          FLAGS: Cloudflare.Flagship.App("FLAGS", {}).pipe(keep),
          CLORO_SLOTS: Cloudflare.DurableObject("CLORO_SLOTS", {
            className: "CloroSlots",
          }),
        }
      : {}),
  };
};

// Prod-only: the existing Hyperdrive config bound by ID. A managed
// Hyperdrive.Connection would need the origin password on every deploy, so
// the config (caching OFF, origin connection limit 30) is managed in the
// Cloudflare dashboard instead.
const hyperdriveBinding = (hyperdriveId: string) => ({
  bindings: [
    { type: "hyperdrive" as const, name: "HYPERDRIVE", id: hyperdriveId },
  ],
});

const optionalVar = (name: string) =>
  Config.string(name).pipe(
    Config.withDefault(""),
    Config.map((value) => value.trim()),
  );

/**
 * A self-host's own hostname (seo.example.com), in a zone on this account. The
 * Worker must list it, or each deploy detaches it. In Cloudflare Access mode
 * the deploy-created Access application protects it too. Hosted prod serves
 * its fixed domains instead.
 */
const readCustomDomain = (prod: boolean) =>
  Effect.gen(function* () {
    if (prod) return "";
    const domain = yield* optionalVar("CUSTOM_DOMAIN");
    if (domain && !/^[a-z0-9.-]+$/i.test(domain)) {
      return yield* Effect.die(
        new Error("CUSTOM_DOMAIN must be a bare hostname (seo.example.com)."),
      );
    }
    return domain;
  });

/** The address of our staff's site (src/server/features/staff). It answers 403
 *  until its Cloudflare Access settings are in place. */
const readStaffHost = (prod: boolean) =>
  prod ? optionalVar("STAFF_HOST") : Effect.succeed("");

const optionalSecret = (name: string) =>
  Config.redacted(name).pipe(
    Config.withDefault(Redacted.make("")),
    Config.map((value) => Redacted.make(Redacted.value(value).trim())),
  );

const accessScopeHint =
  " (if this is a permissions error, re-run `pnpm alchemy login deploy/alchemy/alchemy.run.ts --configure`, answer yes to “Customize OAuth scopes?”, and select access:write alongside the defaults)";

/**
 * The account's workers.dev subdomain (`<name>.workers.dev`): the configured
 * WORKERS_SUBDOMAIN when set, else one API read. Every worker hostname this
 * stack deploys derives from it.
 */
const resolveWorkersSubdomain = (configured: string, scopeHint: string) =>
  Effect.gen(function* () {
    if (configured) return configured;
    const { accountId } = yield* yield* Cloudflare.CloudflareEnvironment;
    const observed = yield* CfWorkers.getSubdomain({ accountId }).pipe(
      Effect.catch((error) =>
        Effect.die(
          new Error(
            `Could not read the workers.dev subdomain: ${String(error)}${scopeHint}`,
          ),
        ),
      ),
    );
    return `${observed.subdomain}.workers.dev`;
  });

/**
 * Self-host auth (AUTH_MODE=cloudflare_access): derive the Access values
 * instead of making the user copy them out of the dashboard. TEAM_DOMAIN is
 * the account's Zero Trust team domain (one API read; the team is created —
 * named after the workers.dev subdomain — if the account has none);
 * POLICY_AUD is the audience tag of an alchemy-provisioned Access
 * application whose allow-policy comes from ACCESS_ALLOWED_EMAILS. Explicit
 * env values always win, so a hand-managed Access application keeps
 * working — set both TEAM_DOMAIN and POLICY_AUD and nothing here provisions.
 */
const resolveSelfHostAccess = (
  stage: string,
  provision: boolean,
  workersSubdomain: string,
  customDomain: string,
) =>
  Effect.gen(function* () {
    let teamDomain = yield* optionalVar("TEAM_DOMAIN");
    let policyAud: Alchemy.Input<string> = yield* optionalVar("POLICY_AUD");
    if (!provision || (teamDomain && policyAud)) {
      return { teamDomain, policyAud };
    }
    const { accountId } = yield* yield* Cloudflare.CloudflareEnvironment;

    // The workers.dev subdomain names both the Access application's hostname
    // (which must exist before the Worker resource does) and an auto-created
    // Zero Trust team.
    const subdomain = yield* resolveWorkersSubdomain(
      workersSubdomain,
      accessScopeHint,
    );

    if (!teamDomain) {
      const organization = yield* ZeroTrust.listOrganizationsForAccount({
        accountId,
      }).pipe(
        Effect.catchTag("OrganizationNotFound", () => Effect.succeed(null)),
        Effect.catch((error) =>
          Effect.die(
            new Error(
              // A 403 access.api.error.not_enabled means Zero Trust was never
              // turned on for the account, not a missing login scope.
              String(error).includes("not_enabled")
                ? "Zero Trust isn't enabled on this Cloudflare account yet. Open https://one.dash.cloudflare.com once and pick the Free plan (Cloudflare creates the team for you), then redeploy."
                : `Could not read the Zero Trust organization: ${String(error)}${accessScopeHint}`,
            ),
          ),
        ),
      );
      if (organization?.authDomain) {
        teamDomain = `https://${organization.authDomain}`;
      } else {
        // Fresh account with no Zero Trust team: create one, named after the
        // workers.dev subdomain — both are globally unique account handles.
        const teamName = subdomain.replace(/\.workers\.dev$/, "");
        yield* ZeroTrust.createOrganizationForAccount({
          accountId,
          name: teamName,
          authDomain: `${teamName}.cloudflareaccess.com`,
        }).pipe(
          Effect.catch((error) =>
            Effect.die(
              new Error(
                `Could not create the Zero Trust team "${teamName}": ${String(error)}${accessScopeHint}. You can also create one by hand — open https://one.dash.cloudflare.com once to pick a team name (free plan is fine), then redeploy.`,
              ),
            ),
          ),
        );
        yield* Console.log(
          `Created the Zero Trust team "${teamName}" (${teamName}.cloudflareaccess.com) — its login page is where Cloudflare Access sends users to sign in.`,
        );
        teamDomain = `https://${teamName}.cloudflareaccess.com`;
      }
    }

    if (!policyAud) {
      const allowedEmails = yield* requireAllowedEmails(
        "Set ACCESS_ALLOWED_EMAILS to the comma-separated emails allowed through Cloudflare Access — or set TEAM_DOMAIN and POLICY_AUD to manage the Access application yourself.",
      );
      const application = yield* emailAccessGate({
        policyId: "SelfHostAllowUsers",
        applicationId: "SelfHostAccess",
        policyName: `open-seo ${stage} self-host users`,
        applicationName: `open-seo ${stage}`,
        domain: `${workerName(stage)}.${subdomain}`,
        extraDomain: customDomain || undefined,
        emails: allowedEmails,
        managedOAuth: true,
      });
      policyAud = application.aud;
    }

    return { teamDomain, policyAud };
  });

// Paid-plan Worker limits. A workflow run shares one subrequest budget across
// its steps: a 10,000-page audit spent the 10,000 default before its
// Lighthouse and billing calls, and a self-hosted AI visibility check spent it
// partway through its answers.
const PAID_WORKER_LIMITS = { cpuMs: 300_000, subrequests: 1_000_000 };

/**
 * The `limits` both workers deploy with. Hosted runs on Workers Paid. A
 * self-host may run on Workers Free, which refuses PAID_WORKER_LIMITS (it caps
 * subrequests at 50) and keeps the plan's defaults. The deploy's login can't
 * read the account's plan, so a throwaway plan-check Worker asks Cloudflare:
 * one upload with the limits and, only when that is refused, one without. A
 * failure of the second upload is a real deploy problem, so it fails the
 * deploy.
 */
const resolveWorkerLimits = (stage: string, selfHost: boolean) =>
  Effect.gen(function* () {
    if (!selfHost) return { limits: PAID_WORKER_LIMITS };
    const { accountId } = yield* yield* Cloudflare.CloudflareEnvironment;
    // A fixed name, so a check left behind by an interrupted deploy is
    // replaced and deleted by the next one.
    const scriptName = `${workerName(stage)}-plan-check`;
    const upload = (limits?: typeof PAID_WORKER_LIMITS) =>
      CfWorkers.putScript({
        accountId,
        scriptName,
        metadata: {
          mainModule: "probe.js",
          compatibilityDate: wrangler.compatibility_date,
          limits,
        },
        files: [
          new File(
            [
              "export default { fetch: () => new Response(null, { status: 404 }) };",
            ],
            "probe.js",
            { type: "application/javascript+module" },
          ),
        ],
      });
    const accepted = yield* upload(PAID_WORKER_LIMITS).pipe(
      Effect.as(true),
      Effect.catch(() => upload().pipe(Effect.as(false))),
      Effect.catch((error) =>
        Effect.die(
          new Error(
            `Could not upload a Worker to check the account's limits: ${String(error)}`,
          ),
        ),
      ),
    );
    yield* CfWorkers.deleteScript({ accountId, scriptName }).pipe(
      Effect.catch((error) =>
        Effect.die(
          new Error(`Could not delete ${scriptName}: ${String(error)}`),
        ),
      ),
    );
    if (accepted) return { limits: PAID_WORKER_LIMITS };
    yield* Console.log(
      "Workers Free: deploying with the plan's default limits. Site audits and AI visibility need Workers Paid (docs/SELF_HOSTING_CLOUDFLARE.md).",
    );
    return {};
  });

// Secrets/vars resolve from Config (`Config.redacted` → Cloudflare
// `secret_text`, `Config.string` → plaintext var). Previews and self-host pass
// an `--env-file`, which the alchemy CLI loads into Config, NOT process.env;
// the production workflow exports them as job/step env instead.
const dataEnv = {
  // AUTH_MODE, DATABASE_PROVIDER, BETTER_AUTH_URL, TEAM_DOMAIN, POLICY_AUD,
  // and OPENSEO_OPERATOR_SECRET are stage-dependent and set in the stack body
  // below, which also replaces an unset BETTER_AUTH_SECRET in password mode.
  DATAFORSEO_API_KEY: optionalSecret("DATAFORSEO_API_KEY"),
  TREG_API_TOKEN: optionalSecret("TREG_API_TOKEN"),
  CLORO_API_KEY: optionalSecret("CLORO_API_KEY"),
  MOZ_API_TOKEN: optionalSecret("MOZ_API_TOKEN"),
  SERP_PROVIDER: optionalVar("SERP_PROVIDER"),
  AI_VISIBILITY_PROVIDER: optionalVar("AI_VISIBILITY_PROVIDER"),
  BYPASS_EMAIL_VERIFICATION: optionalVar("BYPASS_EMAIL_VERIFICATION"),
  BETTER_AUTH_SECRET: optionalSecret("BETTER_AUTH_SECRET"),
  CRAWLER_ACCESS_SECRET: optionalSecret("CRAWLER_ACCESS_SECRET"),
  WEB_BOT_AUTH_JWK: optionalSecret("WEB_BOT_AUTH_JWK"),
  GOOGLE_CLIENT_ID: optionalVar("GOOGLE_CLIENT_ID"),
  GOOGLE_CLIENT_SECRET: optionalSecret("GOOGLE_CLIENT_SECRET"),
  GOOGLE_MAPS_API_KEY: optionalSecret("GOOGLE_MAPS_API_KEY"),
  // Sign in with ChatGPT (hosted only). Unset = no button.
  OPENAI_SIWC_CLIENT_ID: optionalVar("OPENAI_SIWC_CLIENT_ID"),
  OPENAI_SIWC_CLIENT_SECRET: optionalSecret("OPENAI_SIWC_CLIENT_SECRET"),
  OPENROUTER_API_KEY: optionalSecret("OPENROUTER_API_KEY"),
  OPENROUTER_BASE_URL: optionalVar("OPENROUTER_BASE_URL"),
  OPENROUTER_MODEL: optionalVar("OPENROUTER_MODEL"),
  AGENT_MODEL: optionalVar("AGENT_MODEL"),
  CONTEXT_API_KEY: optionalSecret("CONTEXT_API_KEY"),
  AUTUMN_SECRET_KEY: optionalSecret("AUTUMN_SECRET_KEY"),
  AUTUMN_WEBHOOK_SECRET: optionalSecret("AUTUMN_WEBHOOK_SECRET"),
  DUB_API_KEY: optionalSecret("DUB_API_KEY"),
  STRIPE_PROJECTS_SIGNING_SECRET: optionalSecret(
    "STRIPE_PROJECTS_SIGNING_SECRET",
  ),
  STRIPE_PROJECTS_API_KEY: optionalSecret("STRIPE_PROJECTS_API_KEY"),
  STAFF_ACCESS_AUD: optionalVar("STAFF_ACCESS_AUD"),
  META_PIXEL_ID: optionalVar("META_PIXEL_ID"),
  META_CONVERSIONS_API_TOKEN: optionalSecret("META_CONVERSIONS_API_TOKEN"),
  LOOPS_API_KEY: optionalSecret("LOOPS_API_KEY"),
  LOOPS_TRANSACTIONAL_VERIFY_EMAIL_ID: optionalVar(
    "LOOPS_TRANSACTIONAL_VERIFY_EMAIL_ID",
  ),
  LOOPS_TRANSACTIONAL_RESET_PASSWORD_ID: optionalVar(
    "LOOPS_TRANSACTIONAL_RESET_PASSWORD_ID",
  ),
  LOOPS_TRANSACTIONAL_INVITATION_ID: optionalVar(
    "LOOPS_TRANSACTIONAL_INVITATION_ID",
  ),
  LOOPS_PRODUCT_UPDATES_LIST_ID: optionalVar("LOOPS_PRODUCT_UPDATES_LIST_ID"),
  LOOPS_TRANSACTIONAL_ACCOUNT_DELETION_ID: optionalVar(
    "LOOPS_TRANSACTIONAL_ACCOUNT_DELETION_ID",
  ),
  LOOPS_TRANSACTIONAL_ACCOUNT_KEPT_ID: optionalVar(
    "LOOPS_TRANSACTIONAL_ACCOUNT_KEPT_ID",
  ),
  LOOPS_WEEKLY_REPORT_EVENT_NAME: optionalVar("LOOPS_WEEKLY_REPORT_EVENT_NAME"),
  LOOPS_WEBHOOK_SECRET: optionalSecret("LOOPS_WEBHOOK_SECRET"),
  POSTHOG_PUBLIC_KEY: optionalVar("POSTHOG_PUBLIC_KEY"),
  POSTHOG_HOST: optionalVar("POSTHOG_HOST"),
  POSTHOG_PROJECT_ID: optionalVar("POSTHOG_PROJECT_ID"),
  POSTHOG_API_HOST: optionalVar("POSTHOG_API_HOST"),
  POSTHOG_ACCOUNT_DELETION_API_KEY: optionalSecret(
    "POSTHOG_ACCOUNT_DELETION_API_KEY",
  ),
  TURNSTILE_SECRET_KEY: optionalSecret("TURNSTILE_SECRET_KEY"),
  TURNSTILE_SITE_KEY: optionalVar("TURNSTILE_SITE_KEY"),
  // Trustpilot review invitations (src/server/trustpilot). Unset = inert.
  TRUSTPILOT_API_KEY: optionalSecret("TRUSTPILOT_API_KEY"),
  TRUSTPILOT_API_SECRET: optionalSecret("TRUSTPILOT_API_SECRET"),
  TRUSTPILOT_BUSINESS_UNIT_ID: optionalVar("TRUSTPILOT_BUSINESS_UNIT_ID"),
  TRUSTPILOT_BUSINESS_USER_ID: optionalVar("TRUSTPILOT_BUSINESS_USER_ID"),
  TRUSTPILOT_TEMPLATE_ID: optionalVar("TRUSTPILOT_TEMPLATE_ID"),
  // Alchemy reconciles worker vars and secrets on every deploy, so every value
  // must come from the env file / GitHub environment — a dashboard-set one
  // would be wiped.
  OPENSEO_TELEMETRY_DISABLED: optionalVar("OPENSEO_TELEMETRY_DISABLED"),
};

const requireDataForSeoCredentials = (prod: boolean) =>
  Effect.gen(function* () {
    const dataforseoApiKey = Redacted.value(yield* dataEnv.DATAFORSEO_API_KEY);
    const tregApiToken = Redacted.value(yield* dataEnv.TREG_API_TOKEN);
    if (prod && !dataforseoApiKey) {
      return yield* Effect.die(
        new Error("hosted-prod requires DATAFORSEO_API_KEY."),
      );
    }
    if (!dataforseoApiKey && !tregApiToken) {
      return yield* Effect.die(
        new Error(
          "Set DATAFORSEO_API_KEY or TREG_API_TOKEN — see docs/DATAFORSEO_API_KEY.md.",
        ),
      );
    }
  });

export default Alchemy.Stack(
  "open-seo",
  {
    providers: Cloudflare.providers(),
    // Durable state in the Cloudflare state store (an `alchemy-state-store`
    // Worker on this account; one-time `pnpm alchemy cloudflare bootstrap`).
    // CI fetches its auth token from the account Secrets Store each run.
    state: Cloudflare.state(),
  },
  Effect.gen(function* () {
    const stage = yield* Alchemy.Stage;
    const prod = stage === HOSTED_PROD_STAGE;
    // Fail closed: an unset AUTH_MODE gets the Access-gated mode (matching the
    // app's own default in src/lib/auth-mode.ts), never public hosted signup.
    // New self-host deployments get AUTH_MODE=password from deploy/.env.selfhost.example;
    // hosted/local_noauth must be set explicitly.
    const authMode = yield* Config.string("AUTH_MODE").pipe(
      Config.withDefault("cloudflare_access"),
    );
    const databaseProvider = yield* optionalVar("DATABASE_PROVIDER");
    const hyperdriveId = prod ? yield* Config.string("HYPERDRIVE_ID") : "";
    if (prod && (authMode !== "hosted" || databaseProvider !== "postgres")) {
      return yield* Effect.die(
        new Error(
          "hosted-prod requires AUTH_MODE=hosted and DATABASE_PROVIDER=postgres.",
        ),
      );
    }
    yield* requireDataForSeoCredentials(prod);
    const workersSubdomain = yield* readWorkersSubdomain({ required: false });
    const customDomain = yield* readCustomDomain(prod);
    const staffHost = yield* readStaffHost(prod);

    // Auth needs an absolute BETTER_AUTH_URL. Prod sets it explicitly;
    // previews derive it from the worker name and WORKERS_SUBDOMAIN.
    let authUrl: string;
    if (prod) {
      authUrl = yield* optionalVar("BETTER_AUTH_URL");
      if (!authUrl) {
        return yield* Effect.die(
          new Error(
            "Set BETTER_AUTH_URL (https://app.openseo.so) in the production workflow.",
          ),
        );
      }
    } else if (customDomain) {
      authUrl = `https://${customDomain}`;
    } else if (workersSubdomain) {
      authUrl = `https://${workerName(stage)}.${workersSubdomain}`;
    } else if (authMode === "password") {
      // Password accounts need the real public URL (session cookies, the
      // OAuth callbacks MCP clients use). The self-host env file sets no
      // WORKERS_SUBDOMAIN, so read it from the account.
      const subdomain = yield* resolveWorkersSubdomain(workersSubdomain, "");
      authUrl = `https://${workerName(stage)}.${subdomain}`;
    } else if (authMode === "hosted") {
      return yield* Effect.die(
        new Error(
          "Hosted previews derive BETTER_AUTH_URL from WORKERS_SUBDOMAIN — set it to the account's full workers.dev subdomain (shown under Workers & Pages).",
        ),
      );
    } else {
      // local_noauth / cloudflare_access never read BETTER_AUTH_URL —
      // src/lib/auth.ts uses a placeholder baseURL off the hosted path.
      authUrl = "";
    }

    const access = yield* resolveSelfHostAccess(
      stage,
      authMode === "cloudflare_access" && !prod,
      workersSubdomain,
      customDomain,
    );

    // Password accounts need a session secret. The self-host env file sets
    // none: the deploy mints one and keeps it in alchemy state, so redeploys
    // keep every session valid. An explicit BETTER_AUTH_SECRET always wins.
    const configuredAuthSecret = yield* dataEnv.BETTER_AUTH_SECRET;
    const betterAuthSecret =
      authMode === "password" && !Redacted.value(configuredAuthSecret)
        ? yield* Alchemy.makeRandom("BetterAuthSecret")
        : configuredAuthSecret;
    // Operator account commands (`pnpm selfhost:admin`: password resets,
    // accounts outside the invitation flow) stay off until the self-hoster
    // sets a secret for them.
    const operatorSecret = yield* optionalSecret("OPENSEO_OPERATOR_SECRET");

    const workerLimits = yield* resolveWorkerLimits(
      stage,
      authMode === "cloudflare_access" || authMode === "password",
    );

    // Created once and bound into BOTH workers — they share the same
    // D1/KV/R2 (and prod Hyperdrive). OAUTH_KV and FLAGS stay
    // app-worker-only.
    const resources = makeResources(stage, databaseProvider !== "postgres");

    // Aux worker: the site-audit engine (src/audit-worker.ts) — the
    // SiteAuditWorkflow orchestrator and the per-audit AuditScratchpad DO.
    // Its memory spikes (multi-MB Lighthouse payloads, in-flight HTML
    // batches) OOMed the app worker's near-limit baseline heap. Deployed
    // BEFORE the app worker so the app's cross-script workflow/DO bindings
    // always have a target. Takes no direct traffic (url off).
    const auditWorker = yield* Cloudflare.Worker("open-seo-audit", {
      name: `${workerName(stage)}-audit`,
      main: "./dist/open_seo_audit/index.js",
      bundle: false,
      url: false,
      compatibility: {
        date: wrangler.compatibility_date,
        flags: wrangler.compatibility_flags,
      },
      // Audit workflow steps parse and persist batches of HTML — the same
      // CPU allowance the app worker used to carry for them.
      ...workerLimits,
      observability: {
        enabled: wrangler.observability?.enabled ?? true,
        traces: { enabled: wrangler.observability?.traces?.enabled ?? false },
      },
      env: {
        ...(resources.DB ? { DB: resources.DB } : {}),
        KV: resources.KV,
        R2: resources.R2,
        // Deliberately NOT ...dataEnv: this worker crawls and parses
        // attacker-influenced HTML, so it gets only the secrets its code
        // path reads — DataForSEO / treg (Lighthouse), Autumn (metering),
        // PostHog (capture), CRAWLER_ACCESS_SECRET (Shopify signatures),
        // WEB_BOT_AUTH_JWK (request signing). No auth/OAuth/Loops/Turnstile
        // secrets.
        BROWSER: Cloudflare.Browser(),
        CRAWLER_ACCESS_SECRET: dataEnv.CRAWLER_ACCESS_SECRET,
        WEB_BOT_AUTH_JWK: dataEnv.WEB_BOT_AUTH_JWK,
        CONTEXT_API_KEY: dataEnv.CONTEXT_API_KEY,
        DATAFORSEO_API_KEY: dataEnv.DATAFORSEO_API_KEY,
        TREG_API_TOKEN: dataEnv.TREG_API_TOKEN,
        AUTUMN_SECRET_KEY: dataEnv.AUTUMN_SECRET_KEY,
        POSTHOG_PUBLIC_KEY: dataEnv.POSTHOG_PUBLIC_KEY,
        POSTHOG_HOST: dataEnv.POSTHOG_HOST,
        AUTH_MODE: authMode,
        DATABASE_PROVIDER: databaseProvider || "d1",
        // This worker is the code home of the scratchpad DO and the
        // site-audit workflow; the app worker binds to both cross-script.
        AUDIT_SCRATCHPAD: Cloudflare.DurableObject("AUDIT_SCRATCHPAD", {
          className: "AuditScratchpad",
        }),
        // The name must stay in exact sync with wrangler.jsonc's
        // "site-audit-workflow" entry (and the app env mapping below): the
        // alchemy resource id IS this name, so a drift orphans the live
        // registration and deletes it instead of repointing it.
        SITE_AUDIT_WORKFLOW: Cloudflare.Workflow(
          prod ? "site-audit-workflow" : `site-audit-workflow-${stage}`,
          { className: "SiteAuditWorkflow" },
        ),
      },
    }).pipe(Alchemy.RemovalPolicy.retain(prod));

    if (prod) {
      yield* auditWorker.bind("hyperdrive", hyperdriveBinding(hyperdriveId));
    }

    const queues: { SCHEDULED_CLORO?: Cloudflare.Queues.Queue } = prod
      ? {
          SCHEDULED_CLORO: yield* Cloudflare.Queues.Queue("scheduled-cloro", {
            name: "open-seo-scheduled-cloro",
          }).pipe(Alchemy.RemovalPolicy.retain(prod)),
        }
      : {};
    const app = yield* Cloudflare.Worker("open-seo", {
      name: workerName(stage),
      // Prod serves the real domains; the zone is inferred from the hostname.
      domain: prod
        ? ["app.openseo.so", "www.app.openseo.so", staffHost].filter(Boolean)
        : customDomain || undefined,
      // Prebuilt worker from `vite build` (@cloudflare/vite-plugin). The entry
      // exports the DO + WorkflowEntrypoint classes (re-exported by
      // src/server.ts), which `bundle: false` requires. Sibling chunks under
      // assets/ are uploaded as-is by the default module rules.
      main: "./dist/server/index.js",
      bundle: false,
      assets: {
        directory: "./dist/client",
      },
      compatibility: {
        date: wrangler.compatibility_date,
        flags: wrangler.compatibility_flags,
      },
      // RankCheckWorkflow parses SERP batches here, and AI visibility runs
      // make an outgoing request per answer.
      ...workerLimits,
      observability: {
        enabled: wrangler.observability?.enabled ?? true,
        traces: { enabled: wrangler.observability?.traces?.enabled ?? false },
      },
      // Hosted prod pins the fetch handler next to its Postgres primary
      // (PlanetScale, AWS us-east-1); each request makes several sequential
      // Hyperdrive round trips. Other stages run on D1 and keep
      // wrangler.jsonc's Smart Placement.
      placement: prod
        ? { mode: "targeted", region: "aws:us-east-1" }
        : wrangler.placement?.mode === "smart"
          ? { mode: "smart" }
          : undefined,
      // Scheduled rank checks — src/server.ts `scheduled` handler.
      crons: wrangler.triggers.crons,
      env: {
        ...resources,
        ...queues,
        ...dataEnv,
        AUTH_MODE: authMode,
        DATABASE_PROVIDER: databaseProvider || "d1",
        BETTER_AUTH_URL: authUrl,
        BETTER_AUTH_SECRET: betterAuthSecret,
        ...(authMode === "password" && Redacted.value(operatorSecret)
          ? { OPENSEO_OPERATOR_SECRET: operatorSecret }
          : {}),
        // The audit worker above always binds BROWSER; the app worker checks
        // this before it offers "Render JavaScript".
        AUDIT_BROWSER_RENDERING: "true",
        STAFF_HOST: staffHost,
        TEAM_DOMAIN: access.teamDomain,
        POLICY_AUD: access.policyAud,

        // Service binding to the audit worker's AuditEngine entrypoint (cancel
        // and account deletion's scratchpad wipe; env key = binding name).
        AUDIT_ENGINE: auditWorker,

        // Per-user throttle for /mcp API-key auth (see
        // src/server/mcp/api-key-auth.ts). Only this stack declares the
        // binding — the wrangler.jsonc surfaces (local dev, Docker
        // self-host) skip limiting when it's absent.
        MCP_RATE_LIMIT: Cloudflare.RateLimit("MCP_RATE_LIMIT", {
          namespaceId: 1001,
          simple: { limit: 5000, period: 60 },
        }),

        // Throttle for password sign-in and the reset and verification
        // emails, per IP and per email address (see
        // src/server/auth/auth-rate-limit.ts). Generous enough that no real
        // person or shared office IP hits it.
        AUTH_RATE_LIMIT: Cloudflare.RateLimit("AUTH_RATE_LIMIT", {
          namespaceId: 1002,
          simple: { limit: 20, period: 60 },
        }),

        // Per-organization throttle on saving keywords (see
        // src/server/features/keywords/services/research/saved-keywords.ts).
        // One call per 50 keywords: 60 a minute is 3,000 keywords a minute.
        SAVE_KEYWORDS_RATE_LIMIT: Cloudflare.RateLimit(
          "SAVE_KEYWORDS_RATE_LIMIT",
          { namespaceId: 1003, simple: { limit: 60, period: 60 } },
        ),

        // Per-IP throttle on the reports browsers post about the report-only
        // Content-Security-Policy (see src/server/lib/csp.ts). A page that
        // trips the policy sends a handful at once.
        CSP_REPORT_RATE_LIMIT: Cloudflare.RateLimit("CSP_REPORT_RATE_LIMIT", {
          namespaceId: 1004,
          simple: { limit: 30, period: 60 },
        }),

        // Per-link throttle on embed links' widget calls (see
        // src/server/features/embeds/embedRoutes.ts). A page load makes a few;
        // this bounds the Search Console calls one public link can make.
        EMBED_RATE_LIMIT: Cloudflare.RateLimit("EMBED_RATE_LIMIT", {
          namespaceId: 1005,
          simple: { limit: 60, period: 60 },
        }),

        // Preserve the legacy transcript binding for erasure. The audit
        // scratchpad lives privately in the open-seo-audit worker.
        ...Object.fromEntries(
          wrangler.durable_objects.bindings.map((binding) => [
            binding.name,
            Cloudflare.DurableObject(binding.name, {
              className: binding.class_name,
            }),
          ]),
        ),

        // Cloudflare Workflows (upstream props-only form for prebuilt
        // workers). Workflow names are ACCOUNT-scoped: prod owns the
        // unsuffixed names; previews carry the stage suffix so concurrent
        // stages can't repoint each other's workflows (registration is a
        // PUT-as-upsert on the name). Entries carrying a script_name bind
        // cross-script to the audit worker's workflow instead of
        // registering a class of this worker.
        ...Object.fromEntries(
          wrangler.workflows.map((workflow) => [
            workflow.binding,
            Cloudflare.Workflow(
              prod ? workflow.name : `${workflow.name}-${stage}`,
              {
                className: workflow.class_name,
                scriptName: workflow.script_name
                  ? auditWorker.workerName
                  : undefined,
              },
            ),
          ]),
        ),
      },
    }).pipe(
      // Prod adopts the live worker serving app.openseo.so; never delete it
      // on destroy. (Workflow registrations aren't individually retainable —
      // they're created inside the worker provider — but re-registering them
      // is a lossless upsert, unlike deleting the data-bearing resources.)
      Alchemy.RemovalPolicy.retain(prod),
    );

    if (prod) {
      yield* app.bind("hyperdrive", hyperdriveBinding(hyperdriveId));
    }
    if (queues.SCHEDULED_CLORO) {
      // One message occupies a consumer until its Cloro task is terminal.
      // Manual and scheduled rank checks share this pool with scheduled AI.
      yield* Cloudflare.Queues.Consumer("scheduled-cloro-consumer", {
        queueId: queues.SCHEDULED_CLORO.queueId,
        scriptName: app.workerName,
        settings: {
          batchSize: 1,
          maxConcurrency: CLORO_SCHEDULED_CONCURRENCY,
          maxRetries: 10,
          retryDelay: 60,
        },
      });
    }

    return { url: app.url.as<string>() };
  }),
);
