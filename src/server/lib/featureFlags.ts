import { env } from "cloudflare:workers";

/**
 * Every feature flag the server reads, through isFeatureFlagOn. Each is a
 * global boolean in hosted production's Flagship app, created and flipped in
 * the Cloudflare dashboard, so it can change without a deploy. Off is the
 * normal state, and a flag reads off whenever Flagship can't answer, so
 * nothing may depend on one being on.
 */
export enum FeatureFlag {
  // Stops the cron starting scheduled rank checks during a DataForSEO outage.
  // Rank tracking pages warn paid users with a scheduled tracker while it's on.
  PauseScheduledRankChecks = "pause-scheduled-rank-checks",
  // Stops the cron starting scheduled local SEO checks during a DataForSEO outage.
  PauseScheduledLocalChecks = "pause-scheduled-local-checks",
  PauseScheduledSiteAudits = "pause-scheduled-site-audits",
  // Stops new guest accounts for MCP connections; people get the normal
  // sign-in page instead (src/server/auth/guest-accounts.ts).
  PauseMcpGuestAccounts = "pause-mcp-guest-accounts",
  // Shows "Continue with ChatGPT" on the sign-in and sign-up pages. Off until
  // OpenAI approves the OpenSEO app: before that, OpenAI turns away everyone
  // but the app's developers. Delete the flag once the button is on for good.
  ChatGptSignIn = "chatgpt-sign-in",
  // Shows SEO Wrapped: its pages, the one-time invitation, and the Search
  // Console queries behind them. Off, the pages are not found and nothing
  // is queried.
  SeoWrapped = "seo-wrapped",
}

/**
 * Whether a feature flag is on. Only hosted production binds FLAGS
 * (deploy/alchemy/alchemy.run.ts), so self-hosted instances and previews never
 * answer to our flags.
 */
export async function isFeatureFlagOn(flag: FeatureFlag): Promise<boolean> {
  if (!env.FLAGS) return false;
  return env.FLAGS.getBooleanValue(flag, false);
}
