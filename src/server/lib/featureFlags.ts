import type {
  Flagship,
  FlagshipEvaluationContext,
} from "@cloudflare/workers-types";

/**
 * Every feature flag the server reads, through isFeatureFlagOn. Each is a
 * global boolean in hosted production's Flagship app, created and flipped in
 * the Cloudflare dashboard, so it can change without a deploy. Off is the
 * normal state, and a flag reads off whenever Flagship can't answer, so
 * nothing may depend on one being on.
 */
export enum FeatureFlag {
  // Warn about degraded lookups without pausing any scheduled work.
  DataforseoOutage = "dataforseo-outage",
  // Stops the cron starting scheduled rank checks during a DataForSEO outage.
  // Rank tracking pages warn paid users with a scheduled tracker while it's on.
  PauseScheduledRankChecks = "pause-scheduled-rank-checks",
  // Stops the cron starting scheduled local SEO checks during a DataForSEO outage.
  PauseScheduledLocalChecks = "pause-scheduled-local-checks",
  PauseScheduledSiteAudits = "pause-scheduled-site-audits",
  // Shows "Continue with ChatGPT" on the sign-in and sign-up pages. Off until
  // OpenAI approves the OpenSEO app: before that, OpenAI turns away everyone
  // but the app's developers. Delete the flag once the button is on for good.
  ChatGptSignIn = "chatgpt-sign-in",
  // Shows SEO Wrapped: its pages, the one-time invitation, and the Search
  // Console queries behind them. Off, the pages are not found and nothing
  // is queried.
  SeoWrapped = "seo-wrapped",
  // Shows Website management on Integrations and gives the project agent the
  // connected site's tools. Can be on for chosen organizations only.
  WebsiteManagement = "website-management",
  // Offer Moz in Backlinks to selected organizations with a configured token.
  MozBacklinks = "moz-backlinks",
}

/**
 * Numeric feature flags read through getFeatureFlagNumber. Only hosted
 * production binds FLAGS; everywhere else each flag returns its default.
 */
export enum NumericFeatureFlag {
  // Stable percentage of hosted organizations with access to the project agent.
  AgentRolloutPercent = "agent-rollout-percent",
  // Percentage (0-100) of hosted SERP requests routed to cloro.dev instead of
  // DataForSEO. 0 (the default) sends all traffic to DataForSEO.
  CloroSerpTrafficPercent = "cloro-serp-traffic-percent",
  CloroAiLiveTrafficPercent = "cloro-ai-live-traffic-percent",
  CloroAiScheduledTrafficPercent = "cloro-ai-scheduled-traffic-percent",
}

type FlagshipBinding = Pick<Flagship, "getBooleanValue" | "getNumberValue">;

async function getFlagship(): Promise<FlagshipBinding | null> {
  try {
    const workersModule = await import("cloudflare:workers");
    const flags = workersModule.env?.FLAGS;
    return typeof flags === "object" && flags !== null ? flags : null;
  } catch {
    return null;
  }
}

/**
 * Whether hosted production's Flagship binding is present on this Worker.
 */
export async function hasFlagshipBinding(): Promise<boolean> {
  return (await getFlagship()) !== null;
}

/**
 * Whether a feature flag is on. Only hosted production binds FLAGS
 * (deploy/alchemy/alchemy.run.ts), so self-hosted instances and previews never
 * answer to our flags.
 */
export async function isFeatureFlagOn(
  flag: FeatureFlag,
  context?: FlagshipEvaluationContext,
): Promise<boolean> {
  const flags = await getFlagship();
  if (!flags) return false;
  return flags.getBooleanValue(flag, false, context);
}

/**
 * Numeric value of a feature flag, or `defaultValue` when FLAGS is unbound or
 * Flagship fails to answer.
 */
export async function getFeatureFlagNumber(
  flag: NumericFeatureFlag,
  defaultValue = 0,
  ...context: [context?: FlagshipEvaluationContext]
): Promise<number> {
  const flags = await getFlagship();
  if (!flags) return defaultValue;
  try {
    const value = await flags.getNumberValue(flag, defaultValue, ...context);
    return Number.isFinite(value) ? value : defaultValue;
  } catch (error) {
    console.warn(`feature-flags.read-failed (${flag}):`, error);
    return defaultValue;
  }
}
